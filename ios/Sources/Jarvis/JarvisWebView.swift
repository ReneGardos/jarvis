import SwiftUI
import WebKit
import Combine

/// WKWebView med Jarvis og en sikker bro til de native funktioner (NativeBridge).
struct JarvisWebView: UIViewRepresentable {
    let url: URL
    @Binding var failed: Bool

    /// Kun disse værter må vises inde i appen; alt andet åbnes i Safari.
    static let allowedHosts: Set<String> = ["renegardos.github.io"]

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()          // IndexedDB/lokale data bevares mellem opstarter

        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: NativeBridge.bootstrapJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.add(context.coordinator, name: NativeBridge.handlerName)
        config.userContentController = ucc

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.allowsBackForwardNavigationGestures = false
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        web.allowsLinkPreview = false // "hold inde" på forsiden skal flytte kort, ikke åbne link-forhåndsvisning
        context.coordinator.web = web
        context.coordinator.bridge = NativeBridge(webView: web)
        web.load(URLRequest(url: url, cachePolicy: .reloadRevalidatingCacheData))   // spørg altid serveren, om der er en ny udgave
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        let parent: JarvisWebView
        weak var web: WKWebView?
        var bridge: NativeBridge?
        private var ready = false
        private var subs = Set<AnyCancellable>()

        init(_ parent: JarvisWebView) {
            self.parent = parent
            super.init()
            AppModel.shared.$inbox
                .receive(on: RunLoop.main)
                .sink { [weak self] _ in self?.deliverInbox() }
                .store(in: &subs)
            NotificationCenter.default.publisher(for: .jarvisReload)
                .receive(on: RunLoop.main)
                .sink { [weak self] _ in
                    guard let self, let web = self.web else { return }
                    web.load(URLRequest(url: self.parent.url, cachePolicy: .reloadRevalidatingCacheData))
                }
                .store(in: &subs)
        }

        private func deliverInbox() {
            guard ready, let web, !AppModel.shared.inbox.isEmpty else { return }
            let items = AppModel.shared.inbox
            AppModel.shared.inbox.removeAll()
            for m in items {
                // Web-appen registrerer window.jarvisNativeInbox, når den er startet; ellers prøves igen
                web.evaluateJavaScript("window.jarvisNativeInbox ? (window.jarvisNativeInbox(\(m.json)), true) : false") { result, _ in
                    if (result as? Bool) != true {
                        Task { @MainActor in
                            AppModel.shared.inbox.insert(m, at: 0)
                            try? await Task.sleep(nanoseconds: 700_000_000)
                            self.deliverInbox()
                        }
                    }
                }
            }
        }

        // MARK: Navigation
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            ready = true
            parent.failed = false
            deliverInbox()
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            parent.failed = true
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            if url.scheme == "jarvis" {
                AppModel.shared.handle(url: url)
                return decisionHandler(.cancel)
            }
            if ["blob", "data", "about"].contains(url.scheme ?? "") { return decisionHandler(.allow) }
            if let host = url.host, JarvisWebView.allowedHosts.contains(host) { return decisionHandler(.allow) }
            if action.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }   // indlejrede rammer (fx kodeforhåndsvisning)
            UIApplication.shared.open(url)               // eksterne links → Safari
            decisionHandler(.cancel)
        }

        // Links med target=_blank
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url { UIApplication.shared.open(url) }
            return nil
        }

        // Mikrofon (tale) og kamera (håndstyring i Holo-rummet) kun til Jarvis' egen side
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(JarvisWebView.allowedHosts.contains(origin.host) ? .grant : .deny)
        }

        // alert/confirm/prompt fra web-appen som native dialoger
        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            present(UIAlertController(title: nil, message: message, preferredStyle: .alert).with { a in
                a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            }, fallback: completionHandler)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            present(UIAlertController(title: nil, message: message, preferredStyle: .alert).with { a in
                a.addAction(UIAlertAction(title: "Annullér", style: .cancel) { _ in completionHandler(false) })
                a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            }, fallback: { completionHandler(false) })
        }

        func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
            let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
            a.addTextField { $0.text = defaultText }
            a.addAction(UIAlertAction(title: "Annullér", style: .cancel) { _ in completionHandler(nil) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
            present(a, fallback: { completionHandler(nil) })
        }

        private func present(_ vc: UIViewController, fallback: @escaping () -> Void) {
            guard let root = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first?.rootViewController else {
                return fallback()
            }
            var top = root
            while let p = top.presentedViewController { top = p }
            top.present(vc, animated: true)
        }

        // MARK: Broen
        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == NativeBridge.handlerName,
                  let host = message.frameInfo.securityOrigin.host as String?,
                  JarvisWebView.allowedHosts.contains(host),
                  let body = message.body as? [String: Any] else { return }
            bridge?.handle(body)
        }
    }
}

extension UIAlertController {
    func with(_ f: (UIAlertController) -> Void) -> UIAlertController { f(self); return self }
}
