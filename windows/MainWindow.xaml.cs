using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.Web.WebView2.Core;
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
    private bool _webViewReady;
    private string _activeNavigationId = string.Empty;

    private const string NativeBridgeScript = """
    (() => {
      if (window.top !== window || window.__windowsDesktopBridgeInstalled) return;
      window.__windowsDesktopBridgeInstalled = true;
      if (__WIJAHA_WINDOWS__) window.__wijahaWindowsShell = true;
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
          if (items.length) document.documentElement.setAttribute('data-split-sidebar', '1');
          else document.documentElement.removeAttribute('data-split-sidebar');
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
        LayoutRoot.Loaded += LayoutRoot_Loaded;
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
            core.Settings.AreDefaultContextMenusEnabled = true;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsZoomControlEnabled = true;
            core.NavigationStarting += Core_NavigationStarting;
            core.NavigationCompleted += Core_NavigationCompleted;
            core.NewWindowRequested += Core_NewWindowRequested;
            core.PermissionRequested += Core_PermissionRequested;
            core.WebMessageReceived += Core_WebMessageReceived;
            var bridgeScript = NativeBridgeScript.Replace("__WIJAHA_WINDOWS__",
                _settings.NativeAuthMode == "wijaha-pkce" ? "true" : "false");
            await core.AddScriptToExecuteOnDocumentCreatedAsync(bridgeScript);
            Web.Source = new Uri(_settings.StartUrl);
        }
        catch
        {
            LoadingOverlay.Visibility = Visibility.Collapsed;
            ErrorOverlay.Visibility = Visibility.Visible;
        }
    }

    private void Core_NavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
    {
        LoadingOverlay.Visibility = Visibility.Visible;
        ErrorOverlay.Visibility = Visibility.Collapsed;
        if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri)) return;
        if (uri.Scheme is "http" or "https" or "about") return;

        args.Cancel = true;
        _ = global::Windows.System.Launcher.LaunchUriAsync(uri);
    }

    private void Core_NavigationCompleted(CoreWebView2 sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        LoadingOverlay.Visibility = Visibility.Collapsed;
        ErrorOverlay.Visibility = args.IsSuccess ? Visibility.Collapsed : Visibility.Visible;

        if (args.IsSuccess && !string.IsNullOrWhiteSpace(sender.DocumentTitle))
            Title = $"{sender.DocumentTitle} · {_settings.DisplayName}";

        BackButton.IsEnabled = sender.CanGoBack;
        ForwardButton.IsEnabled = sender.CanGoForward;
    }

    private void Core_NewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
    {
        if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri)) return;

        // Google requires OAuth sign-in from a system browser, not an embedded WebView.
        if (uri.Host.Equals("accounts.google.com", StringComparison.OrdinalIgnoreCase) &&
            (uri.AbsolutePath.Contains("oauth", StringComparison.OrdinalIgnoreCase) ||
             uri.AbsolutePath.Contains("signin", StringComparison.OrdinalIgnoreCase)))
        {
            args.Handled = true;
            _ = global::Windows.System.Launcher.LaunchUriAsync(uri);
        }
    }

    private void Core_PermissionRequested(CoreWebView2 sender, CoreWebView2PermissionRequestedEventArgs args)
    {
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
        try
        {
            using var message = JsonDocument.Parse(args.TryGetWebMessageAsString());
            var root = message.RootElement;
            if (!root.TryGetProperty("type", out var type)) return;
            if (type.GetString() == "wijaha-google-signin" && _settings.NativeAuthMode == "wijaha-pkce")
            {
                _ = StartWijahaSignInAsync();
                return;
            }
            if (type.GetString() != "native-navigation") return;
            if (!root.TryGetProperty("data", out var data)) return;

            var direction = ReadString(data, "direction");
            AppNav.FlowDirection = direction.Equals("rtl", StringComparison.OrdinalIgnoreCase)
                ? FlowDirection.RightToLeft : FlowDirection.LeftToRight;
            _activeNavigationId = ReadString(data, "active");

            if (data.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array)
                UpdateNativeNavigation(items);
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
        var previousGroup = string.Empty;

        foreach (var item in items.EnumerateArray())
        {
            var id = ReadString(item, "id");
            var label = ReadString(item, "label");
            if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(label)) continue;

            var group = ReadString(item, "group");
            if (_nativeItems.Count > 0 && group.Length > 0 && previousGroup.Length > 0 &&
                !group.Equals(previousGroup, StringComparison.Ordinal))
                AppNav.MenuItems.Add(new NavigationViewItemSeparator());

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

    private void Back_Click(object sender, RoutedEventArgs e) => GoBack();
    private void Forward_Click(object sender, RoutedEventArgs e) => GoForward();
    private void Refresh_Click(object sender, RoutedEventArgs e) => Web.CoreWebView2?.Reload();
    private void Print_Click(object sender, RoutedEventArgs e) => _ = Web.CoreWebView2?.ExecuteScriptAsync("window.print()");
    private async void OpenBrowser_Click(object sender, RoutedEventArgs e) => await OpenCurrentPageInBrowser();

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
