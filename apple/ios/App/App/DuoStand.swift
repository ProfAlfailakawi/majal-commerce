// DuoStand.swift — «وضع الوقفة» (owner, 11 Dec 2026): iPhone Duo half open with the fold
// horizontal. The page is told where the fold is, so it can show above and control below.
// Copied verbatim into every app, like DuoLayoutRules.swift.
#if canImport(UIKit)
import UIKit
import WebKit

@MainActor
public final class DuoStandProbe: UIView {
    private weak var webView: WKWebView?
    private var partiallyOpen = false
    private var last = ""
    private var loadObserver: NSKeyValueObservation?

    /// Call once with the shell's web view. The probe rides on top of it, invisible and untouchable.
    public static func attach(to webView: WKWebView) {
        guard #available(iOS 27.1, *), !webView.subviews.contains(where: { $0 is DuoStandProbe }) else { return }
        let probe = DuoStandProbe(frame: webView.bounds)
        probe.webView = webView
        probe.isUserInteractionEnabled = false
        probe.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        probe.addInteraction(UIHingeInteraction { [weak probe] _, update in
            probe?.partiallyOpen = update.hinge?.status == .partiallyOpen
            probe?.setNeedsLayout()
        })
        // A new document starts without the attribute: say it again after every load.
        probe.loadObserver = webView.observe(\.isLoading, options: [.new]) { [weak probe] _, change in
            if change.newValue == false { Task { @MainActor in probe?.resend() } }
        }
        webView.addSubview(probe)
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        var fold: CGRect?
        if #available(iOS 27.1, *), partiallyOpen {
            for region in reservedRegions(kind: .division) where region.isActive {
                let r = region.frame.intersection(bounds)
                // A horizontal fold only: wider than tall, with real room above and below.
                guard r.width > r.height, r.minY > 120, bounds.height - r.maxY > 120 else { continue }
                fold = r
            }
        }
        let script = DuoStandScript.make(top: fold.map { Double($0.minY) }, bottom: fold.map { Double($0.maxY) })
        guard script != last else { return }
        last = script
        webView?.evaluateJavaScript(script, completionHandler: nil)
    }

    /// Re-send after a page load (the new document starts without the attribute).
    public func resend() { if !last.isEmpty { webView?.evaluateJavaScript(last, completionHandler: nil) } }
}
#endif

/// The page contract: `html[data-duo-stand]` plus `--duo-fold-top` / `--duo-fold-bottom` (CSS px in
/// the viewport), and a `duo-stand` event with `{active}`. Foundation-free on purpose.
enum DuoStandScript {
    static func make(top: Double?, bottom: Double?) -> String {
        let active = top != nil && bottom != nil
        let t = Int((top ?? 0).rounded()), b = Int((bottom ?? 0).rounded())
        return """
        (function(){var r=document.documentElement;if(!r)return;
        if(\(active)){r.setAttribute('data-duo-stand','');r.style.setProperty('--duo-fold-top','\(t)px');r.style.setProperty('--duo-fold-bottom','\(b)px');}
        else{r.removeAttribute('data-duo-stand');r.style.removeProperty('--duo-fold-top');r.style.removeProperty('--duo-fold-bottom');}
        window.dispatchEvent(new CustomEvent('duo-stand',{detail:{active:\(active)}}));})();
        """
    }
}
