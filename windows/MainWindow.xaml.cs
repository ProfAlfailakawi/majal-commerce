using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.Web.WebView2.Core;
using Microsoft.Windows.Storage.Pickers;
using System.Net.Http;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Windows.System;

namespace Alfailakawi.Windows;

public sealed partial class MainWindow : Window
{
    private readonly WindowsAppSettings _settings = WindowsAppSettings.Load();
    private readonly List<NavigationViewItem> _nativeItems = new();
    private readonly List<Window> _popupWindows = new();
    private bool _webViewReady;
    private readonly HashSet<ulong> _cancelledNavigations = new();
    private string _activeNavigationId = string.Empty;
    private string _lastNativeNavigationSnapshot = string.Empty;
    private DateTimeOffset? _checkoutStartedAt;
    private TaskCompletionSource<string>? _scheduleHandoff;
    private TaskCompletionSource<Uri>? _adminGoogleCallback;
    private string _adminGoogleState = string.Empty;
    private bool _authFlowBusy;

    private static readonly HttpClient AuthHttp = new();

    private const string NativeBridgeScript = """
    (() => {
      if (window.top !== window || window.__windowsDesktopBridgeInstalled) return;
      window.__windowsDesktopBridgeInstalled = true;
      if (__WIJAHA_WINDOWS__) window.__wijahaWindowsShell = true;
      if (__SCHEDULE_WINDOWS__) window.__scheduleWindowsShell = true;
      const send = () => {
        try {
          const native = window.__nativeNav || {};
          const items = Array.isArray(native.items) ? native.items.slice(0, 100).map(item => ({
            id: String(item?.id ?? ''), label: String(item?.label ?? ''),
            badge: String(item?.badge ?? ''), symbol: String(item?.symbol ?? ''),
            group: String(item?.group ?? '')
          })) : [];
          const direction = document.documentElement.getAttribute('dir') ||
            (String(document.documentElement.lang || '').toLowerCase().startsWith('ar') ? 'rtl' : 'ltr');
          if (items.length) {
            document.documentElement.setAttribute('data-native-shell', 'split');
            document.documentElement.setAttribute('data-split-sidebar', '1');
          } else {
            document.documentElement.removeAttribute('data-native-shell');
            document.documentElement.removeAttribute('data-split-sidebar');
          }
          window.chrome.webview.postMessage(JSON.stringify({
            type: 'native-navigation',
            data: { items, active: String(native.active ?? ''), direction }
          }));
        } catch (_) { }
      };
      window.addEventListener('native-nav', send);
      window.addEventListener('load', send, { once: true });
      window.setInterval(send, 1400);
      send();
    })();
    """;

    private const string AdminGoogleAuthScript = """
    (() => {
      if (window.top !== window || !window.chrome?.webview || window.__adminWindowsAuthInstalled) return;
      window.__adminWindowsAuthInstalled = true;
      const existing = window.Capacitor || {};
      if (typeof existing.isNativePlatform === 'function' && existing.isNativePlatform()) return;
      const login = () => new Promise((resolve, reject) => {
        let settled = false;
        const finish = (detail) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          window.removeEventListener('admin-windows-google-result', onResult);
          if (typeof detail?.idToken === 'string' && detail.idToken.split('.').length === 3) {
            resolve({ provider: 'google', result: { idToken: detail.idToken } });
          } else {
            const error = new Error('Google sign-in did not complete.');
            error.code = detail?.error === 'cancelled' ? 'admin/cancelled' : 'admin/google-sign-in-failed';
            reject(error);
          }
        };
        const onResult = (event) => finish(event.detail || {});
        const timer = setTimeout(() => finish({ error: 'timeout' }), 180000);
        window.addEventListener('admin-windows-google-result', onResult);
        try { window.chrome.webview.postMessage(JSON.stringify({ type: 'admin-google-signin' })); }
        catch (_) { finish({ error: 'unavailable' }); }
      });
      const plugin = {
        initialize: () => Promise.resolve(),
        login,
        logout: () => Promise.resolve()
      };
      window.Capacitor = Object.assign({}, existing, {
        isNativePlatform: () => true,
        getPlatform: () => 'windows',
        Plugins: Object.assign({}, existing.Plugins || {}, { SocialLogin: plugin })
      });
    })();
    """;

    public MainWindow()
    {
        InitializeComponent();
        Title = _settings.DisplayName;
        BrandName.Text = _settings.DisplayName;
        BrandSubtitle.Text = _settings.EnglishName;
        LoadingTitle.Text = _settings.DisplayName;
        AppNav.Header = _settings.DisplayName;
        AppNav.FlowDirection = FlowDirection.RightToLeft;
        BuildStaticNavigation();
        AddKeyboardShortcuts();
        LayoutRoot.ActualThemeChanged += (_, _) => ApplyAppTheme();
        ApplyAppTheme();
        LayoutRoot.Loaded += LayoutRoot_Loaded;
        // The outage screen promises to leave by itself when the connection returns.
        global::Windows.Networking.Connectivity.NetworkInformation.NetworkStatusChanged += _ =>
        {
            if (global::Windows.Networking.Connectivity.NetworkInformation.GetInternetConnectionProfile() is null) return;
            DispatcherQueue.TryEnqueue(() =>
            {
                if (ErrorOverlay.Visibility == Visibility.Visible) Web.CoreWebView2?.Reload();
            });
        };
    }

    private void ApplyAppTheme()
    {
        var color = LayoutRoot.ActualTheme == ElementTheme.Dark
            ? ParseHexColor(_settings.BackgroundDark)
            : ParseHexColor(_settings.BackgroundLight);
        var brush = new Microsoft.UI.Xaml.Media.SolidColorBrush(color);
        LayoutRoot.Background = brush;
        AppNav.Background = brush;
    }

    private static global::Windows.UI.Color ParseHexColor(string value)
    {
        var hex = value.Trim().TrimStart('#');
        if (hex.Length != 6 || !uint.TryParse(hex, System.Globalization.NumberStyles.HexNumber,
                System.Globalization.CultureInfo.InvariantCulture, out var rgb))
            return global::Windows.UI.Color.FromArgb(255, 24, 28, 26);

        return global::Windows.UI.Color.FromArgb(255, (byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb);
    }

    private void BuildStaticNavigation()
    {
        AppNav.MenuItems.Clear();
        AppNav.FooterMenuItems.Clear();

        var home = new NavigationViewItem
        {
            Content = "الرئيسية",
            Tag = "__home",
            Icon = new SymbolIcon(Symbol.Home)
        };
        AppNav.MenuItems.Add(home);
        AppNav.SelectedItem = home;

        AppNav.FooterMenuItems.Add(new NavigationViewItem
        {
            Content = "فتح في المتصفح",
            Tag = "__browser",
            Icon = new SymbolIcon(Symbol.Globe)
        });
        AppNav.FooterMenuItems.Add(new NavigationViewItem
        {
            Content = "حول التطبيق",
            Tag = "__about",
            Icon = new SymbolIcon(Symbol.Help)
        });
    }

    private void AddKeyboardShortcuts()
    {
        AddShortcut(VirtualKey.R, VirtualKeyModifiers.Control, () => Web.CoreWebView2?.Reload());
        AddShortcut(VirtualKey.F, VirtualKeyModifiers.Control, () => _ = FindInPageAsync());
        AddShortcut(VirtualKey.P, VirtualKeyModifiers.Control, () => _ = Web.CoreWebView2?.ExecuteScriptAsync("window.print()"));
        AddShortcut(VirtualKey.Left, VirtualKeyModifiers.Menu, GoBack);
        AddShortcut(VirtualKey.Right, VirtualKeyModifiers.Menu, GoForward);
    }

    private void AddShortcut(VirtualKey key, VirtualKeyModifiers modifiers, Action action)
    {
        var accelerator = new KeyboardAccelerator { Key = key, Modifiers = modifiers };
        accelerator.Invoked += (_, args) =>
        {
            action();
            args.Handled = true;
        };
        LayoutRoot.KeyboardAccelerators.Add(accelerator);
    }

    private async void LayoutRoot_Loaded(object sender, RoutedEventArgs e)
    {
        if (_webViewReady) return;
        _webViewReady = true;

        try
        {
            await Web.EnsureCoreWebView2Async();
            var core = Web.CoreWebView2;
            // This WebView2 already hosts the website; Windows has no native-screen-to-web switch.
            core.Settings.AreDefaultContextMenusEnabled = true;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsZoomControlEnabled = true;
            core.NavigationStarting += Core_NavigationStarting;
            core.NavigationCompleted += Core_NavigationCompleted;
            core.NewWindowRequested += Core_NewWindowRequested;
            core.PermissionRequested += Core_PermissionRequested;
            core.DownloadStarting += Core_DownloadStarting;
            core.WebMessageReceived += Core_WebMessageReceived;
            var bridgeScript = NativeBridgeScript
                .Replace("__WIJAHA_WINDOWS__", _settings.NativeAuthMode == "wijaha-pkce" ? "true" : "false")
                .Replace("__SCHEDULE_WINDOWS__", _settings.NativeAuthMode == "schedulekw-handoff" ? "true" : "false");
            await core.AddScriptToExecuteOnDocumentCreatedAsync(bridgeScript);
            if (_settings.NativeAuthMode == "admin-google-pkce")
                await core.AddScriptToExecuteOnDocumentCreatedAsync(AdminGoogleAuthScript);
            Web.Source = new Uri(_settings.StartUrl);
        }
        catch
        {
            LoadingOverlay.Visibility = Visibility.Collapsed;
            SetErrorOverlayVisibility(Visibility.Visible);
        }
    }

    private void Core_NavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
    {
        LoadingOverlay.Visibility = Visibility.Visible;
        SetErrorOverlayVisibility(Visibility.Collapsed);
        if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri)) return;
        if (uri.Scheme == "about" && uri.AbsoluteUri.Equals("about:blank", StringComparison.OrdinalIgnoreCase)) return;
        if (uri.Scheme == "https" && uri.UserInfo.Length == 0 && _settings.IsInAppHost(uri.Host))
        {
            _checkoutStartedAt = null;
            return;
        }
        if (uri.Scheme == "https" && uri.UserInfo.Length == 0 && IsCheckoutActive() &&
            (_settings.IsCheckoutHost(uri.Host) || args.IsRedirected)) return;
        if (uri.Scheme == "https" && uri.UserInfo.Length == 0 &&
            IsTrustedPageSource(sender.Source) && _settings.IsCheckoutHost(uri.Host))
        {
            _checkoutStartedAt = DateTimeOffset.UtcNow;
            return;
        }

        args.Cancel = true;
        _cancelledNavigations.Add(args.NavigationId);
        var isExternalAppLink = uri.Scheme is "mailto" or "tel" or "sms" or "facetime" or "whatsapp";
        var isUserLink = args.IsUserInitiated && !args.IsRedirected &&
            (uri.Scheme is "http" or "https");
        if (isExternalAppLink || isUserLink)
            _ = global::Windows.System.Launcher.LaunchUriAsync(uri);
    }

    private void Core_NavigationCompleted(CoreWebView2 sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        LoadingOverlay.Visibility = Visibility.Collapsed;
        // A link we handed to Windows (or a download) leaves the current page on screen; it is not a connection failure.
        if (_cancelledNavigations.Remove(args.NavigationId) ||
            args.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
        SetErrorOverlayVisibility(args.IsSuccess ? Visibility.Collapsed : Visibility.Visible);

        if (args.IsSuccess && !string.IsNullOrWhiteSpace(sender.DocumentTitle))
            Title = $"{sender.DocumentTitle} · {_settings.DisplayName}";

        BackButton.IsEnabled = sender.CanGoBack;
        ForwardButton.IsEnabled = sender.CanGoForward;
    }

    private async void Core_NewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
    {
        if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) || !IsTrustedPageSource(sender.Source))
        {
            args.Handled = true;
            return;
        }

        // Google requires OAuth sign-in from a system browser, not an embedded WebView.
        if (uri.Host.Equals("accounts.google.com", StringComparison.OrdinalIgnoreCase) &&
            (uri.AbsolutePath.Contains("oauth", StringComparison.OrdinalIgnoreCase) ||
             uri.AbsolutePath.Contains("signin", StringComparison.OrdinalIgnoreCase)))
        {
            args.Handled = true;
            _ = global::Windows.System.Launcher.LaunchUriAsync(uri);
            return;
        }

        if (!args.IsUserInitiated || uri.Scheme is not ("https" or "about"))
        {
            args.Handled = true;
            return;
        }

        var deferral = args.GetDeferral();
        try
        {
            var popup = new WebView2();
            var popupWindow = new Window { Title = _settings.DisplayName, Content = popup };
            await popup.EnsureCoreWebView2Async(sender.Environment);
            ConfigurePopup(popup.CoreWebView2);
            popupWindow.Closed += (_, _) => _popupWindows.Remove(popupWindow);
            _popupWindows.Add(popupWindow);
            args.NewWindow = popup.CoreWebView2;
            args.Handled = true;
            popupWindow.Activate();
        }
        catch
        {
            args.Handled = true;
        }
        finally
        {
            deferral.Complete();
        }
    }

    private void ConfigurePopup(CoreWebView2 core)
    {
        core.Settings.AreDefaultContextMenusEnabled = true;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsZoomControlEnabled = true;
        core.NavigationStarting += (popupSender, args) =>
        {
            if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri)) { args.Cancel = true; return; }
            if (IsGoogleOAuth(uri))
            {
                args.Cancel = true;
                _ = global::Windows.System.Launcher.LaunchUriAsync(uri);
                return;
            }
            if (uri.Scheme is "https" or "about") return;
            args.Cancel = true;
            if (uri.Scheme is "http" or "mailto" or "tel" or "sms" or "facetime" or "whatsapp")
                _ = global::Windows.System.Launcher.LaunchUriAsync(uri);
        };
        core.PermissionRequested += Core_PermissionRequested;
        core.DownloadStarting += Core_DownloadStarting;
        core.NewWindowRequested += Core_NewWindowRequested;
    }

    private bool IsCheckoutActive()
    {
        if (_checkoutStartedAt is not { } startedAt) return false;
        var age = DateTimeOffset.UtcNow - startedAt;
        if (age < TimeSpan.Zero || age >= TimeSpan.FromMinutes(30))
        {
            _checkoutStartedAt = null;
            return false;
        }
        return true;
    }

    private static bool IsGoogleOAuth(Uri uri) =>
        uri.Host.Equals("accounts.google.com", StringComparison.OrdinalIgnoreCase) &&
        (uri.AbsolutePath.Contains("oauth", StringComparison.OrdinalIgnoreCase) ||
         uri.AbsolutePath.Contains("signin", StringComparison.OrdinalIgnoreCase));

    private async void Core_DownloadStarting(CoreWebView2 sender, CoreWebView2DownloadStartingEventArgs args)
    {
        if (!IsTrustedDownloadSource(sender.Source)) return;

        var deferral = args.GetDeferral();
        try
        {
            var fileName = Path.GetFileName(args.DownloadOperation.ResultFilePath);
            var picker = new FileSavePicker(AppWindow.Id)
            {
                SuggestedFileName = string.IsNullOrWhiteSpace(fileName) ? "download" : fileName
            };
            var result = await picker.PickSaveFileAsync();
            if (result is null)
            {
                args.Cancel = true;
                return;
            }

            args.ResultFilePath = result.Path;
            args.Handled = true;
        }
        catch (Exception)
        {
            // Keep WebView2's built-in download behavior if the native picker is unavailable.
            args.Handled = false;
            args.Cancel = false;
        }
        finally
        {
            deferral.Complete();
        }
    }

    private void Core_PermissionRequested(CoreWebView2 sender, CoreWebView2PermissionRequestedEventArgs args)
    {
        var trustedOrigin = Uri.TryCreate(args.Uri, UriKind.Absolute, out var origin) &&
            origin.Scheme == "https" && _settings.IsInAppHost(origin.Host);
        if (!trustedOrigin)
        {
            args.State = CoreWebView2PermissionState.Deny;
            args.Handled = true;
            return;
        }

        if (args.PermissionKind == CoreWebView2PermissionKind.Camera && !_settings.Permissions.Camera)
        {
            args.State = CoreWebView2PermissionState.Deny;
            args.Handled = true;
        }
        else if (args.PermissionKind == CoreWebView2PermissionKind.Microphone && !_settings.Permissions.Microphone)
        {
            args.State = CoreWebView2PermissionState.Deny;
            args.Handled = true;
        }
        // Enabled device permissions retain WebView2's consent prompt and Windows privacy controls.
    }

    private void Core_WebMessageReceived(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (!IsTrustedPageSource(args.Source)) return;

        try
        {
            using var message = JsonDocument.Parse(args.TryGetWebMessageAsString());
            var root = message.RootElement;
            var type = ReadString(root, "type");
            if (type == "wijaha-google-signin" && _settings.NativeAuthMode == "wijaha-pkce")
            {
                _ = StartWijahaSignInAsync();
                return;
            }
            if (type == "schedule-app-handoff" && _settings.NativeAuthMode == "schedulekw-handoff")
            {
                _ = StartScheduleHandoffAsync(ReadString(root, "challenge"));
                return;
            }
            if (type == "admin-google-signin" && _settings.NativeAuthMode == "admin-google-pkce")
            {
                _ = StartAdminGoogleSignInAsync();
                return;
            }
            if (type != "native-navigation") return;
            if (!root.TryGetProperty("data", out var data)) return;

            var direction = ReadString(data, "direction");
            _activeNavigationId = ReadString(data, "active");

            if (data.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array)
            {
                var navigationSnapshot = JsonSerializer.Serialize(new
                {
                    direction,
                    active = _activeNavigationId,
                    items = items.GetRawText()
                });
                if (!navigationSnapshot.Equals(_lastNativeNavigationSnapshot, StringComparison.Ordinal))
                {
                    _lastNativeNavigationSnapshot = navigationSnapshot;
                    AppNav.FlowDirection = direction.Equals("rtl", StringComparison.OrdinalIgnoreCase)
                        ? FlowDirection.RightToLeft : FlowDirection.LeftToRight;
                    UpdateNativeNavigation(items);
                }
            }
        }
        catch (JsonException) { }
        catch (InvalidOperationException) { }
    }

    private void UpdateNativeNavigation(JsonElement items)
    {
        AppNav.MenuItems.Clear();
        AppNav.MenuItems.Add(new NavigationViewItem
        {
            Content = "الرئيسية",
            Tag = "__home",
            Icon = new SymbolIcon(Symbol.Home)
        });
        _nativeItems.Clear();
        // Offer the same useful destinations at the top of the Windows navigation.
        // Only destinations supplied by the signed-in page are eligible.
        var quickTitles = new string[] { "غرفة العمليات", "الموافقات", "السوق", "المشاريع" };
        var quickItems = items.EnumerateArray()
            .Where(item => !string.IsNullOrWhiteSpace(ReadString(item, "id")))
            .ToList();
        var quickIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var title in quickTitles)
        {
            if (quickIds.Count == 4) break;
            foreach (var item in quickItems)
            {
                var id = ReadString(item, "id");
                if (ReadString(item, "label") != title || !quickIds.Add(id)) continue;
                AppNav.MenuItems.Add(new NavigationViewItem
                {
                    Content = title,
                    Tag = id,
                    Icon = IconFor(ReadString(item, "symbol"))
                });
                break;
            }
        }
        if (quickIds.Count > 0) AppNav.MenuItems.Add(new NavigationViewItemSeparator());
        var previousGroup = string.Empty;

        foreach (var item in items.EnumerateArray())
        {
            var id = ReadString(item, "id");
            var label = ReadString(item, "label");
            if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(label)) continue;

            var group = ReadString(item, "group");
            if (_nativeItems.Count > 0 && group.Length > 0 && previousGroup.Length > 0 &&
                !group.Equals(previousGroup, StringComparison.Ordinal))
            {
                AppNav.MenuItems.Add(new NavigationViewItemSeparator());
            }

            var badge = ReadString(item, "badge");
            var navItem = new NavigationViewItem
            {
                Content = badge.Length > 0 ? $"{label}  ·  {badge}" : label,
                Tag = id,
                Icon = IconFor(ReadString(item, "symbol"))
            };
            AppNav.MenuItems.Add(navItem);
            _nativeItems.Add(navItem);
            previousGroup = group;
        }

        AppNav.SelectedItem = _nativeItems.FirstOrDefault(item =>
            string.Equals(item.Tag?.ToString(), _activeNavigationId, StringComparison.Ordinal)) ?? AppNav.MenuItems[0];
    }

    private static IconElement IconFor(string symbol)
    {
        var key = symbol.ToLowerInvariant();
        var icon = key switch
        {
            var s when s.Contains("home") => Symbol.Home,
            var s when s.Contains("search") => Symbol.Find,
            var s when s.Contains("calendar") || s.Contains("schedule") => Symbol.Calendar,
            var s when s.Contains("book") || s.Contains("library") => Symbol.Bookmarks,
            var s when s.Contains("user") || s.Contains("account") => Symbol.Contact,
            var s when s.Contains("people") || s.Contains("student") => Symbol.People,
            var s when s.Contains("setting") || s.Contains("tool") => Symbol.Setting,
            var s when s.Contains("message") || s.Contains("chat") => Symbol.Message,
            var s when s.Contains("news") || s.Contains("notice") => Symbol.Message,
            var s when s.Contains("file") || s.Contains("document") => Symbol.Page,
            var s when s.Contains("work") || s.Contains("project") => Symbol.Folder,
            var s when s.Contains("bell") || s.Contains("notif") => Symbol.Message,
            _ => Symbol.Folder
        };
        return new SymbolIcon(icon);
    }

    private async void AppNav_ItemInvoked(NavigationView sender, NavigationViewItemInvokedEventArgs args)
    {
        if (args.InvokedItemContainer is not NavigationViewItem item) return;
        var tag = item.Tag?.ToString() ?? string.Empty;

        if (tag == "__home")
        {
            Web.Source = new Uri(_settings.StartUrl);
            return;
        }
        if (tag == "__browser")
        {
            await OpenCurrentPageInBrowser();
            return;
        }
        if (tag == "__about")
        {
            var dialog = new ContentDialog
            {
                XamlRoot = LayoutRoot.XamlRoot,
                Title = _settings.DisplayName,
                Content = "تطبيق Windows أصلي مبني بـ WinUI 3، مع قائمة Fluent ووجهات التطبيق الكاملة.",
                CloseButtonText = "حسناً"
            };
            await dialog.ShowAsync();
            return;
        }

        if (string.IsNullOrWhiteSpace(tag) || Web.CoreWebView2 is null) return;
        var id = JsonSerializer.Serialize(tag);
        var script = $"(() => {{ const actions = window.__nativeNavActions || {{}}; const id = {id}; if (typeof actions.open === 'function') actions.open(id); else if (typeof actions.go === 'function') actions.go(id); else if (typeof actions.navigate === 'function') actions.navigate(id); }})()";
        await Web.CoreWebView2.ExecuteScriptAsync(script);
    }

    private void SetErrorOverlayVisibility(Visibility visibility)
    {
        ErrorOverlay.Visibility = visibility;
        RefreshButton.Visibility = visibility == Visibility.Visible ? Visibility.Collapsed : Visibility.Visible;
    }

    private void Back_Click(object sender, RoutedEventArgs e) => GoBack();
    private void Forward_Click(object sender, RoutedEventArgs e) => GoForward();
    private void Refresh_Click(object sender, RoutedEventArgs e) => Web.CoreWebView2?.Reload();
    private void Print_Click(object sender, RoutedEventArgs e) => _ = Web.CoreWebView2?.ExecuteScriptAsync("window.print()");
    private async void Find_Click(object sender, RoutedEventArgs e) => await FindInPageAsync();
    private async void OpenBrowser_Click(object sender, RoutedEventArgs e) => await OpenCurrentPageInBrowser();

    private async Task FindInPageAsync()
    {
        if (Web.CoreWebView2 is null) return;
        var input = new TextBox { PlaceholderText = "اكتب كلمة للبحث في الصفحة", MinWidth = 320 };
        var dialog = new ContentDialog
        {
            XamlRoot = LayoutRoot.XamlRoot,
            Title = "بحث في الصفحة",
            Content = input,
            PrimaryButtonText = "بحث",
            CloseButtonText = "إلغاء",
            DefaultButton = ContentDialogButton.Primary
        };
        if (await dialog.ShowAsync() != ContentDialogResult.Primary || string.IsNullOrWhiteSpace(input.Text)) return;

        var query = JsonSerializer.Serialize(input.Text.Trim());
        var found = await Web.CoreWebView2.ExecuteScriptAsync($"window.find({query}, false, false, true, false, false, false)");
        if (!found.Equals("true", StringComparison.OrdinalIgnoreCase))
        {
            var notice = new ContentDialog
            {
                XamlRoot = LayoutRoot.XamlRoot,
                Title = "بحث في الصفحة",
                Content = "لم يتم العثور على نتيجة.",
                CloseButtonText = "حسناً"
            };
            await notice.ShowAsync();
        }
    }

    private void GoBack()
    {
        if (Web.CoreWebView2?.CanGoBack == true) Web.CoreWebView2.GoBack();
    }

    private void GoForward()
    {
        if (Web.CoreWebView2?.CanGoForward == true) Web.CoreWebView2.GoForward();
    }

    private async Task OpenCurrentPageInBrowser()
    {
        var page = Web.CoreWebView2?.Source ?? _settings.StartUrl;
        if (Uri.TryCreate(page, UriKind.Absolute, out var uri))
            await global::Windows.System.Launcher.LaunchUriAsync(uri);
    }

    public void HandleProtocolActivation(Uri uri)
    {
        if (_settings.NativeAuthMode == "schedulekw-handoff" &&
            uri.Scheme.Equals("schedulekw", StringComparison.OrdinalIgnoreCase) &&
            uri.Host.Equals("handoff", StringComparison.OrdinalIgnoreCase) &&
            (uri.AbsolutePath is "" or "/") && uri.UserInfo.Length == 0 &&
            _scheduleHandoff is not null)
        {
            var code = QueryValue(uri, "code");
            var error = QueryValue(uri, "error");
            _scheduleHandoff.TrySetResult(IsOpaqueToken(code) ? $"code:{code}" : $"error:{(error.Length > 0 ? error : "failed")}");
            return;
        }

        if (_settings.NativeAuthMode == "admin-google-pkce" && _adminGoogleCallback is not null &&
            uri.Scheme.Equals(AdminGoogleProtocolScheme(), StringComparison.OrdinalIgnoreCase) &&
            uri.AbsolutePath.Equals("/oauth2redirect", StringComparison.Ordinal) && uri.UserInfo.Length == 0)
            _adminGoogleCallback.TrySetResult(uri);
    }

    private bool IsTrustedPageSource(string source) =>
        Uri.TryCreate(source, UriKind.Absolute, out var uri) && uri.Scheme == "https" && _settings.IsInAppHost(uri.Host);

    private bool IsTrustedDownloadSource(string source) =>
        Uri.TryCreate(source, UriKind.Absolute, out var uri) &&
        uri.Scheme == "https" &&
        (_settings.IsInAppHost(uri.Host) || _settings.IsCheckoutHost(uri.Host) || _settings.IsAllowedHost(uri.Host));


    private async Task StartScheduleHandoffAsync(string challenge)
    {
        if (_scheduleHandoff is not null || Web.CoreWebView2 is null || !IsOpaqueToken(challenge)) return;

        var completion = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        _scheduleHandoff = completion;
        try
        {
            var signIn = new Uri(new Uri(_settings.StartUrl),
                $"/app-handoff/start?challenge={Uri.EscapeDataString(challenge)}");
            if (!await global::Windows.System.Launcher.LaunchUriAsync(signIn))
                throw new InvalidOperationException("تعذّر فتح المتصفح لتسجيل الدخول.");

            using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(3));
            var result = await completion.Task.WaitAsync(timeout.Token);
            var detail = result.StartsWith("code:", StringComparison.Ordinal)
                ? new Dictionary<string, string?> { ["code"] = result[5..], ["error"] = null }
                : new Dictionary<string, string?>
                {
                    ["code"] = null,
                    ["error"] = result.StartsWith("error:", StringComparison.Ordinal) ? result[6..] : "failed"
                };
            var payload = JsonSerializer.Serialize(detail);
            await Web.CoreWebView2.ExecuteScriptAsync(
                $"window.dispatchEvent(new CustomEvent('app-handoff', {{ detail: {payload} }}));");
        }
        catch (OperationCanceledException)
        {
            await DispatchScheduleHandoffErrorAsync("failed");
        }
        catch
        {
            await DispatchScheduleHandoffErrorAsync("failed");
        }
        finally
        {
            _scheduleHandoff = null;
        }
    }

    private async Task DispatchScheduleHandoffErrorAsync(string error)
    {
        if (Web.CoreWebView2 is null) return;
        var payload = JsonSerializer.Serialize(new { error });
        await Web.CoreWebView2.ExecuteScriptAsync(
            $"window.dispatchEvent(new CustomEvent('app-handoff', {{ detail: {payload} }}));");
    }

    private async Task StartAdminGoogleSignInAsync()
    {
        if (_settings.NativeAuthMode != "admin-google-pkce" || Web.CoreWebView2 is null ||
            string.IsNullOrWhiteSpace(_settings.GoogleClientId) || _authFlowBusy) return;

        _authFlowBusy = true;
        var verifier = Base64Url(RandomNumberGenerator.GetBytes(32));
        var challenge = Base64Url(SHA256.HashData(Encoding.UTF8.GetBytes(verifier)));
        _adminGoogleState = Base64Url(RandomNumberGenerator.GetBytes(24));
        var completion = new TaskCompletionSource<Uri>(TaskCreationOptions.RunContinuationsAsynchronously);
        _adminGoogleCallback = completion;
        try
        {
            var redirectUri = $"{AdminGoogleProtocolScheme()}:/oauth2redirect";
            var parameters = new Dictionary<string, string>
            {
                ["client_id"] = _settings.GoogleClientId,
                ["redirect_uri"] = redirectUri,
                ["response_type"] = "code",
                ["scope"] = "openid email profile",
                ["code_challenge"] = challenge,
                ["code_challenge_method"] = "S256",
                ["state"] = _adminGoogleState,
                ["prompt"] = "select_account"
            };
            var query = string.Join("&", parameters.Select(pair =>
                $"{Uri.EscapeDataString(pair.Key)}={Uri.EscapeDataString(pair.Value)}"));
            var authorization = new Uri($"https://accounts.google.com/o/oauth2/v2/auth?{query}");
            if (!await global::Windows.System.Launcher.LaunchUriAsync(authorization))
                throw new InvalidOperationException("تعذّر فتح المتصفح لتسجيل الدخول.");

            using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(3));
            var callback = await completion.Task.WaitAsync(timeout.Token);
            var callbackState = QueryValue(callback, "state");
            if (!string.Equals(callbackState, _adminGoogleState, StringComparison.Ordinal))
                throw new InvalidOperationException("تعذّر التحقق من عودة تسجيل الدخول.");

            var code = QueryValue(callback, "code");
            if (code.Length is 0 or > 4096 || code.Any(char.IsWhiteSpace))
            {
                var error = QueryValue(callback, "error");
                await DispatchAdminGoogleResultAsync(null, error == "access_denied" ? "cancelled" : "failed");
                return;
            }

            using var tokenResponse = await AuthHttp.PostAsync("https://oauth2.googleapis.com/token",
                new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["client_id"] = _settings.GoogleClientId,
                    ["code"] = code,
                    ["code_verifier"] = verifier,
                    ["grant_type"] = "authorization_code",
                    ["redirect_uri"] = redirectUri
                }));
            if (!tokenResponse.IsSuccessStatusCode)
                throw new InvalidOperationException("تعذّر إكمال تسجيل الدخول بحساب Google.");

            using var tokenJson = JsonDocument.Parse(await tokenResponse.Content.ReadAsStringAsync());
            var idToken = tokenJson.RootElement.TryGetProperty("id_token", out var tokenValue)
                ? tokenValue.GetString() ?? string.Empty : string.Empty;
            if (idToken.Split('.').Length != 3 || idToken.Any(char.IsWhiteSpace))
                throw new InvalidOperationException("لم يصل رمز هوية صالح من Google.");

            await DispatchAdminGoogleResultAsync(idToken, null);
        }
        catch (OperationCanceledException)
        {
            await DispatchAdminGoogleResultAsync(null, "cancelled");
        }
        catch
        {
            await DispatchAdminGoogleResultAsync(null, "failed");
        }
        finally
        {
            _adminGoogleCallback = null;
            _adminGoogleState = string.Empty;
            _authFlowBusy = false;
        }
    }

    private async Task DispatchAdminGoogleResultAsync(string? idToken, string? error)
    {
        if (Web.CoreWebView2 is null) return;
        var payload = JsonSerializer.Serialize(new { idToken, error });
        await Web.CoreWebView2.ExecuteScriptAsync(
            $"window.dispatchEvent(new CustomEvent('admin-windows-google-result', {{ detail: {payload} }}));");
    }

    private string AdminGoogleProtocolScheme() => string.Join('.',
        _settings.GoogleClientId.Split('.', StringSplitOptions.RemoveEmptyEntries).Reverse());

    private static bool IsOpaqueToken(string value) => value.Length == 43 && value.All(character =>
        character is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' or '-' or '_');

    private async Task StartWijahaSignInAsync()
    {
        if (_settings.NativeAuthMode != "wijaha-pkce" || Web.CoreWebView2 is null) return;

        try
        {
            var verifier = Base64Url(RandomNumberGenerator.GetBytes(32));
            var challenge = Base64Url(SHA256.HashData(Encoding.UTF8.GetBytes(verifier)));
            var port = FindLoopbackPort();
            using var listener = new HttpListener();
            listener.Prefixes.Add($"http://127.0.0.1:{port}/");
            listener.Start();

            var callback = $"http://127.0.0.1:{port}/";
            var signIn = new Uri(new Uri(_settings.StartUrl),
                $"/auth/native?challenge={Uri.EscapeDataString(challenge)}&callback={Uri.EscapeDataString(callback)}");
            if (!await global::Windows.System.Launcher.LaunchUriAsync(signIn))
                throw new InvalidOperationException("تعذّر فتح المتصفح لتسجيل الدخول.");

            using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(3));
            var context = await listener.GetContextAsync().WaitAsync(timeout.Token);
            var requestUrl = context.Request.Url;
            if (requestUrl is null || requestUrl.Host != "127.0.0.1" || requestUrl.Port != port || requestUrl.AbsolutePath != "/")
                throw new InvalidOperationException("عنوان العودة من المتصفح غير صالح.");

            var code = QueryValue(requestUrl, "code");
            if (string.IsNullOrWhiteSpace(code))
                throw new InvalidOperationException("لم يكتمل تسجيل الدخول بحساب Google.");

            const string responseHtml = "<!doctype html><html lang='ar' dir='rtl'><meta charset='utf-8'><title>تم تسجيل الدخول</title><body style='font:16px system-ui;padding:40px;text-align:center'>تم تسجيل الدخول. يمكنك العودة إلى التطبيق.</body></html>";
            var response = Encoding.UTF8.GetBytes(responseHtml);
            context.Response.StatusCode = 200;
            context.Response.ContentType = "text/html; charset=utf-8";
            context.Response.ContentLength64 = response.Length;
            await context.Response.OutputStream.WriteAsync(response);
            context.Response.Close();

            var exchange = new Uri(new Uri(_settings.StartUrl),
                $"/api/auth/native-exchange?code={Uri.EscapeDataString(code)}&verifier={Uri.EscapeDataString(verifier)}");
            Web.CoreWebView2.Navigate(exchange.ToString());
        }
        catch (OperationCanceledException)
        {
            await ShowAuthMessageAsync("انتهت مهلة تسجيل الدخول. حاول مرة أخرى.");
        }
        catch (Exception)
        {
            await ShowAuthMessageAsync("تعذّر تسجيل الدخول. حاول مرة أخرى.");
        }
    }

    private async Task ShowAuthMessageAsync(string message)
    {
        var dialog = new ContentDialog
        {
            XamlRoot = LayoutRoot.XamlRoot,
            Title = "تسجيل الدخول",
            Content = message,
            CloseButtonText = "حسناً"
        };
        await dialog.ShowAsync();
    }

    private static int FindLoopbackPort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static string QueryValue(Uri uri, string name)
    {
        foreach (var pair in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var parts = pair.Split('=', 2);
            if (parts.Length == 2 && Uri.UnescapeDataString(parts[0]) == name)
                return Uri.UnescapeDataString(parts[1].Replace('+', ' '));
        }
        return string.Empty;
    }

    private static string ReadString(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value)) return string.Empty;
        return value.ValueKind switch
        {
            JsonValueKind.String => value.GetString() ?? string.Empty,
            JsonValueKind.Number => value.ToString(),
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => string.Empty
        };
    }
}
