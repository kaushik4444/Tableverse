import Capacitor
import UIKit
import WebKit

/// The app's one screen: the Tableverse site in Capacitor's web view.
///
/// It does the same two things as MainActivity on Android:
///  - the page gets no native bridge. Capacitor's message handler and scripts are removed before the first page loads, so a script on
///    the site can never reach CapacitorHttp or the other built-in plugins. The site uses none of them.
///  - invite links (https://playtableverse.com/play/<game>#CODE) open in the app.
class TableverseViewController: CAPBridgeViewController {
    private static let bridgeHandlerName = "bridge" // WebViewDelegationHandler.handlerName; checked by tests/ios-config.test.js
    private static let invitePath = "/play/"

    private var navigation: OfflineAwareNavigation?

    /// Runs after the web view exists and before it loads anything (CAPBridgeViewController.loadView).
    override open func capacitorDidLoad() {
        guard let webView = webView else { return }
        let content = webView.configuration.userContentController
        content.removeScriptMessageHandler(forName: Self.bridgeHandlerName)
        content.removeAllUserScripts()

        if let original = webView.navigationDelegate as? (NSObject & WKNavigationDelegate) {
            let wrapped = OfflineAwareNavigation(original: original, offlinePage: bridge?.config.errorPathURL)
            navigation = wrapped // the web view keeps only a weak reference
            webView.navigationDelegate = wrapped
        }
    }

    /// Opens an invite link. Returns false for every other address, which then stays in the browser.
    @discardableResult
    func openInvite(_ url: URL) -> Bool {
        guard let site = bridge?.config.serverURL, url.scheme == "https", url.host == site.host,
              url.path.hasPrefix(Self.invitePath) else { return false }
        webView?.load(URLRequest(url: url))
        return true
    }
}

/// Capacitor's own navigation handler, except when a page cannot be loaded: a load that was only replaced by another one is ignored,
/// and everything else shows the "try again" page that ships with the app.
final class OfflineAwareNavigation: NSObject, WKNavigationDelegate {
    private let original: NSObject & WKNavigationDelegate
    private let offlinePage: URL?

    init(original: NSObject & WKNavigationDelegate, offlinePage: URL?) {
        self.original = original
        self.offlinePage = offlinePage
    }

    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || original.responds(to: selector)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        original.responds(to: selector) ? original : nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showOfflinePage(in: webView, after: error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showOfflinePage(in: webView, after: error)
    }

    private func showOfflinePage(in webView: WKWebView, after error: Error) {
        let failure = error as NSError
        guard failure.domain == NSURLErrorDomain, failure.code != NSURLErrorCancelled, let page = offlinePage else { return }
        webView.load(URLRequest(url: page))
    }
}
