import Capacitor
import UIKit

/// Capacitor's view controller with Cellestra's own plugins (folders from the Files picker, printing) and the
/// web view's edge swipe for Back.
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CellestraFilesPlugin())
        bridge?.registerPluginInstance(CellestraPrintPlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // A swipe from the left edge walks the page's history: it closes a dialog, a menu or a sheet, as Back does.
        webView?.allowsBackForwardNavigationGestures = true
    }
}
