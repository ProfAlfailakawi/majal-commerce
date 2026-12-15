using Microsoft.UI.Xaml;
using Microsoft.UI.Dispatching;
using Microsoft.Windows.AppLifecycle;
using Windows.ApplicationModel.Activation;

namespace Alfailakawi.Windows;

public partial class App : Application
{
    private MainWindow? _window;
    private DispatcherQueue? _dispatcherQueue;

    public App()
    {
        InitializeComponent();
    }

    protected override async void OnLaunched(Microsoft.UI.Xaml.LaunchActivatedEventArgs args)
    {
        var current = AppInstance.GetCurrent();
        var main = AppInstance.FindOrRegisterForKey("main");
        if (!main.IsCurrent)
        {
            await current.RedirectActivationToAsync(current.GetActivatedEventArgs());
            return;
        }

        _dispatcherQueue = DispatcherQueue.GetForCurrentThread();
        main.Activated += Main_Activated;
        _window = new MainWindow();
        _window.Activate();
        HandleActivation(current.GetActivatedEventArgs());
    }

    private void Main_Activated(object? sender, AppActivationArguments args)
    {
        _dispatcherQueue?.TryEnqueue(() => HandleActivation(args));
    }

    private void HandleActivation(AppActivationArguments args)
    {
        if (args.Kind == ExtendedActivationKind.Protocol && args.Data is ProtocolActivatedEventArgs protocol)
            _window?.HandleProtocolActivation(protocol.Uri);
        _window?.Activate();
    }
}
