import Capacitor
import UIKit
import WebKit

/// Printing and Export PDF on iOS. The page sends the print document's HTML (the same one the desktop app prints)
/// with its paper and margins; an off-screen web view lays it out, and iOS's print sheet prints it, or its pages
/// are written to a PDF that the Files picker saves where the user chooses.
@objc(CellestraPrintPlugin)
public class CellestraPrintPlugin: CAPPlugin, CAPBridgedPlugin, WKNavigationDelegate, UIDocumentPickerDelegate,
    UIPrintInteractionControllerDelegate
{
    public let identifier = "CellestraPrintPlugin"
    public let jsName = "CellestraPrint"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exportPdf", returnType: CAPPluginReturnPromise),
    ]

    /// The web view laying out the document, and what to do once it has loaded.
    private var layoutView: WKWebView?
    private var loaded: ((WKWebView) -> Void)?
    private var failed: ((Error) -> Void)?
    /// The paper of the job in progress, in points.
    private var paper = CGSize(width: 595.3, height: 841.9)
    private var pendingExport: CAPPluginCall?

    @objc func print(_ call: CAPPluginCall) {
        guard let html = call.getString("html") else { return call.reject("Nothing to print") }
        layOut(html, call) { [weak self] view in
            guard let self, let host = self.bridge?.viewController?.view else { return call.reject("No window") }
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = call.getString("name") ?? "Cellestra"
            info.orientation = self.paper.width > self.paper.height ? .landscape : .portrait
            let controller = UIPrintInteractionController.shared
            controller.printInfo = info
            controller.delegate = self
            controller.printPageRenderer = self.renderer(for: view, call)
            let done: UIPrintInteractionController.CompletionHandler = { _, completed, error in
                self.finish()
                if let error { call.reject(error.localizedDescription) } else { call.resolve(["done": completed]) }
            }
            // An iPad shows the print options as a popover, so it needs a place to point at.
            let middle = CGRect(x: host.bounds.midX, y: host.bounds.midY, width: 1, height: 1)
            if UIDevice.current.userInterfaceIdiom == .pad {
                controller.present(from: middle, in: host, animated: true, completionHandler: done)
            } else {
                controller.present(animated: true, completionHandler: done)
            }
        }
    }

    @objc func exportPdf(_ call: CAPPluginCall) {
        guard let html = call.getString("html") else { return call.reject("Nothing to export") }
        let name = Self.pdfName(call.getString("name") ?? "Cellestra.pdf")
        layOut(html, call) { [weak self] view in
            guard let self, let vc = self.bridge?.viewController else { return call.reject("No window") }
            let data = Self.pdf(from: self.renderer(for: view, call), paper: self.paper)
            self.finish()
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("export", isDirectory: true)
            let file = dir.appendingPathComponent(name)
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try data.write(to: file, options: .atomic)
            } catch {
                return call.reject("Couldn’t make the PDF: \(error.localizedDescription)")
            }
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            self.pendingExport?.resolve([:])
            self.pendingExport = call
            vc.present(picker, animated: true)
        }
    }

    // MARK: Picking where the PDF goes

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        pendingExport?.resolve(urls.first.map { ["name": $0.lastPathComponent] } ?? [:])
        pendingExport = nil
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pendingExport?.resolve([:])
        pendingExport = nil
    }

    // MARK: Paper

    public func printInteractionController(_ controller: UIPrintInteractionController,
                                           choosePaper paperList: [UIPrintPaper]) -> UIPrintPaper {
        UIPrintPaper.bestPaper(forPageSize: paper, withPapersFrom: paperList)
    }

    // MARK: Layout

    /// Loads `html` into an off-screen web view, then calls `then` on the main thread.
    private func layOut(_ html: String, _ call: CAPPluginCall, then: @escaping (WKWebView) -> Void) {
        DispatchQueue.main.async {
            let mm = { (key: String, fallback: Double) in CGFloat((call.getDouble(key) ?? fallback) * 72 / 25.4) }
            self.paper = CGSize(width: mm("width", 210), height: mm("height", 297))
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            let view = WKWebView(frame: CGRect(origin: .zero, size: self.paper), configuration: config)
            view.navigationDelegate = self
            self.layoutView = view
            self.loaded = then
            self.failed = { error in call.reject("Couldn’t lay out the pages: \(error.localizedDescription)") }
            view.loadHTMLString(html, baseURL: nil)
        }
    }

    public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === layoutView, let loaded else { return }
        self.loaded = nil
        loaded(webView)
    }

    public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loadFailed(webView, error)
    }

    public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                        withError error: Error) {
        loadFailed(webView, error)
    }

    private func loadFailed(_ webView: WKWebView, _ error: Error) {
        guard webView === layoutView else { return }
        let failed = self.failed
        finish()
        failed?(error)
    }

    private func finish() {
        layoutView = nil
        loaded = nil
        failed = nil
    }

    /// Pages of the paper's size with the page setup's margins (mm), which the document's own pages fill.
    private func renderer(for view: WKWebView, _ call: CAPPluginCall) -> UIPrintPageRenderer {
        let mm = { (key: String) in CGFloat((call.getDouble(key) ?? 0) * 72 / 25.4) }
        let renderer = PaperRenderer(paper: paper, margins: UIEdgeInsets(
            top: mm("top"), left: mm("left"), bottom: mm("bottom"), right: mm("right")))
        renderer.addPrintFormatter(view.viewPrintFormatter(), startingAtPageAt: 0)
        return renderer
    }

    private static func pdf(from renderer: UIPrintPageRenderer, paper: CGSize) -> Data {
        let data = NSMutableData()
        UIGraphicsBeginPDFContextToData(data, CGRect(origin: .zero, size: paper), nil)
        renderer.prepare(forDrawingPages: NSRange(location: 0, length: renderer.numberOfPages))
        let bounds = UIGraphicsGetPDFContextBounds()
        for page in 0..<renderer.numberOfPages {
            UIGraphicsBeginPDFPage()
            renderer.drawPage(at: page, in: bounds)
        }
        UIGraphicsEndPDFContext()
        return data as Data
    }

    /// A file name for the PDF: no folders in it, and ending in .pdf.
    private static func pdfName(_ name: String) -> String {
        let clean = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        let base = clean.isEmpty || clean.hasPrefix(".") ? "Cellestra" + clean : clean
        return base.lowercased().hasSuffix(".pdf") ? base : base + ".pdf"
    }
}

/// A page renderer with a fixed paper size and printable area, for a PDF the print sheet doesn't size.
private final class PaperRenderer: UIPrintPageRenderer {
    private let paper: CGRect
    private let printable: CGRect

    init(paper size: CGSize, margins: UIEdgeInsets) {
        paper = CGRect(origin: .zero, size: size)
        printable = paper.inset(by: margins)
        super.init()
    }

    override var paperRect: CGRect { paper }
    override var printableRect: CGRect { printable }
}
