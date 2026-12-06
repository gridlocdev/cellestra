import Capacitor
import CryptoKit
import Foundation
import UIKit
import UniformTypeIdentifiers

/// Cellestra's folders on iOS: the app's own Documents folder (On My iPhone ▸ Cellestra in Files), always listed
/// first, and folders the user picks in the Files picker (iCloud Drive, another provider), kept as bookmarks so they open again after a relaunch, and the file calls the web client's bridge
/// needs inside them. Every path must lie inside a granted folder, after following symlinks. The rules for
/// versions, conflicts and names live in the bridge script (apps/ios/src/documents.ts).
@objc(CellestraFilesPlugin)
public class CellestraFilesPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    public let identifier = "CellestraFilesPlugin"
    public let jsName = "CellestraFiles"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pickFolder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "folders", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "currentVersion", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "move", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "watch", returnType: CAPPluginReturnPromise),
    ]

    private static let bookmarksKey = "cellestra.folderBookmarks"
    /// The key the page knows the app's own folder by; its path changes when the app is reinstalled or updated.
    private static let ownKey = "/Cellestra"
    private static let notFound = "CELLESTRA_NOT_FOUND"
    private static let exists = "CELLESTRA_EXISTS"
    /// Our own temp files, as the desktop names them: `.<name>.<16 hex>.tmp`.
    private static let tempFile = try! NSRegularExpression(pattern: "^\\..+\\.[0-9a-f]{16}\\.tmp$")

    /// One file call at a time, off the main thread.
    private let queue = DispatchQueue(label: "dev.gridloc.cellestra.files")
    /// Granted folders by key (the path they had when picked), resolved to where they are now.
    private var roots: [String: URL] = [:]
    private var pendingPick: CAPPluginCall?
    private var presenter: FolderPresenter?

    // MARK: Folders

    @objc func pickFolder(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else { return call.reject("No window to show the picker in") }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
            picker.delegate = self
            picker.allowsMultipleSelection = false
            self.pendingPick?.resolve([:])
            self.pendingPick = call
            vc.present(picker, animated: true)
        }
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pendingPick else { return }
        pendingPick = nil
        guard let url = urls.first else { return call.resolve([:]) }
        queue.async {
            guard url.startAccessingSecurityScopedResource() || FileManager.default.isReadableFile(atPath: url.path)
            else { return call.reject("Cellestra wasn’t given access to that folder.") }
            do {
                let data = try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
                let key = url.standardizedFileURL.path
                var saved = self.savedBookmarks()
                saved[key] = data
                UserDefaults.standard.set(saved, forKey: Self.bookmarksKey)
                self.roots[key] = url
                call.resolve(["key": key, "path": url.path, "own": Self.isOwn(url)])
            } catch {
                call.reject("Cellestra couldn’t keep access to that folder: \(error.localizedDescription)")
            }
        }
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pendingPick?.resolve([:])
        pendingPick = nil
    }

    /// Every granted folder by key, with where it is now. A folder whose bookmark doesn't resolve now (deleted, or
    /// its provider unavailable) comes without a path, and its bookmark is kept in case it comes back.
    @objc func folders(_ call: CAPPluginCall) {
        queue.async {
            var saved = self.savedBookmarks()
            let own = Self.ownFolder()
            self.roots[Self.ownKey] = own
            var out: [[String: Any]] = [["key": Self.ownKey, "path": own.path, "own": true]]
            for (key, data) in saved {
                var stale = false
                guard let url = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil,
                                         bookmarkDataIsStale: &stale)
                else {
                    out.append(["key": key])
                    continue
                }
                if self.roots[key] == nil { _ = url.startAccessingSecurityScopedResource() }
                if stale, let fresh = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil,
                                                            relativeTo: nil) {
                    saved[key] = fresh
                }
                self.roots[key] = url
                out.append(["key": key, "path": url.path, "own": Self.isOwn(url)])
            }
            UserDefaults.standard.set(saved, forKey: Self.bookmarksKey)
            call.resolve(["folders": out])
        }
    }

    /// The app's Documents folder, which Files shows as On My iPhone (or iPad) ▸ Cellestra.
    private static func ownFolder() -> URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }

    private static func isOwn(_ url: URL) -> Bool {
        realPath(url.standardizedFileURL) == realPath(ownFolder().standardizedFileURL)
    }

    private func savedBookmarks() -> [String: Data] {
        UserDefaults.standard.dictionary(forKey: Self.bookmarksKey) as? [String: Data] ?? [:]
    }

    // MARK: Files

    @objc func stat(_ call: CAPPluginCall) {
        run(call) { url in
            guard let s = Self.statOf(url.path) else { return [:] }
            return ["stat": s]
        }
    }

    @objc func list(_ call: CAPPluginCall) {
        run(call) { dir in
            guard Self.statOf(dir.path) != nil else { throw PluginError(Self.notFound, dir.lastPathComponent) }
            let names = try FileManager.default.contentsOfDirectory(atPath: dir.path)
            var entries: [[String: Any]] = []
            for raw in names {
                if Self.isTemp(raw) { continue }
                // A file iCloud hasn't downloaded yet shows as ".<name>.icloud". List it under its real name and
                // start the download, so opening it finds it there.
                var name = raw
                if raw.hasPrefix("."), raw.hasSuffix(".icloud"), raw.count > 8 {
                    name = String(raw.dropFirst().dropLast(7))
                    try? FileManager.default.startDownloadingUbiquitousItem(at: dir.appendingPathComponent(name))
                    if names.contains(name) { continue }
                    entries.append(["name": name, "kind": "file", "size": 0, "modified": 0, "created": 0, "ino": 0])
                    continue
                }
                let child = dir.appendingPathComponent(name)
                guard (try? self.confined(child.path)) != nil, var s = Self.statOf(child.path) else { continue }
                s["name"] = name
                entries.append(s)
            }
            return ["entries": entries]
        }
    }

    /// The file's bytes, the stat of exactly those bytes, and their version (a hash, as the desktop app's).
    @objc func read(_ call: CAPPluginCall) {
        run(call) { url in
            let (bytes, stat) = try self.contents(of: url)
            return ["data": bytes.base64EncodedString(), "stat": stat, "version": Self.version(of: bytes)]
        }
    }

    /// The version of the file as it is now, without sending its bytes to the page; none when there is no file.
    @objc func currentVersion(_ call: CAPPluginCall) {
        run(call) { url in
            guard Self.statOf(url.path) != nil else { return [:] }
            do {
                return ["version": Self.version(of: try self.contents(of: url).0)]
            } catch let e as PluginError where e.code == Self.notFound {
                return [:]
            }
        }
    }

    /// Writes the file atomically: the bytes go to a temp file in the same folder, which is flushed and then
    /// renamed over the file, so a crash leaves the old file or the new one, never part of either.
    @objc func write(_ call: CAPPluginCall) {
        run(call) { url in
            guard let base64 = call.getString("data"), let bytes = Data(base64Encoded: base64) else {
                throw PluginError("", "No data to write")
            }
            var failure: Error?
            try self.coordinate(writing: url) { at in
                do {
                    let temp = at.deletingLastPathComponent().appendingPathComponent(Self.tempName(at.lastPathComponent))
                    guard FileManager.default.createFile(atPath: temp.path, contents: nil) else {
                        throw PluginError("", "Couldn’t write \(at.lastPathComponent)")
                    }
                    do {
                        let handle = try FileHandle(forWritingTo: temp)
                        try handle.write(contentsOf: bytes)
                        try handle.synchronize()
                        try handle.close()
                        if Darwin.rename(temp.path, at.path) != 0 { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
                    } catch {
                        try? FileManager.default.removeItem(at: temp)
                        throw error
                    }
                } catch {
                    failure = error
                }
            }
            if let failure { throw Self.mapped(failure, url) }
            guard let s = Self.statOf(url.path) else { throw PluginError(Self.notFound, url.lastPathComponent) }
            return ["stat": s, "version": Self.version(of: bytes)]
        }
    }

    /// Renames a file. A taken name is refused, except a change of case on one file.
    @objc func move(_ call: CAPPluginCall) {
        run(call) { from in
            guard let toPath = call.getString("to") else { throw PluginError("", "No destination") }
            let to = try self.confined(toPath)
            guard let src = Self.statOf(from.path) else { throw PluginError(Self.notFound, from.lastPathComponent) }
            if let dest = Self.statOf(to.path), (dest["ino"] as? Double) != (src["ino"] as? Double) {
                throw PluginError(Self.exists, "“\(to.lastPathComponent)” already exists there")
            }
            var failure: Error?
            var coordError: NSError?
            NSFileCoordinator(filePresenter: nil).coordinate(
                writingItemAt: from, options: .forMoving, writingItemAt: to, options: .forReplacing,
                error: &coordError
            ) { a, b in
                // rename(2), not moveItem: it also changes only the case of a name on a disk that ignores case.
                if Darwin.rename(a.path, b.path) != 0 { failure = POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
            }
            if let error = coordError ?? failure { throw Self.mapped(error, from) }
            return [:]
        }
    }

    /// Reports changes inside the folder that other apps make (the Files app, a sync provider) as `changed`
    /// events; no path stops watching.
    @objc func watch(_ call: CAPPluginCall) {
        queue.async { [self] in
            if let old = self.presenter { NSFileCoordinator.removeFilePresenter(old) }
            self.presenter = nil
            guard let path = call.getString("path") else { return call.resolve() }
            do {
                let url = try self.confined(path)
                // Weak: the presenter's queue may report a change after the plugin is gone.
                let presenter = FolderPresenter(url) { [weak self] changed in
                    self?.notifyListeners("changed", data: ["paths": changed.map(\.path)])
                }
                NSFileCoordinator.addFilePresenter(presenter)
                self.presenter = presenter
                call.resolve()
            } catch {
                call.reject(Self.message(error))
            }
        }
    }

    // MARK: Helpers

    /// Runs a file call on the queue with its `path` checked, turning thrown errors into rejections.
    private func run(_ call: CAPPluginCall, _ body: @escaping (URL) throws -> [String: Any]) {
        queue.async {
            do {
                guard let path = call.getString("path") else { throw PluginError("", "No path") }
                call.resolve(try body(try self.confined(path)))
            } catch {
                call.reject(Self.message(error))
            }
        }
    }

    /// The bytes of the file at `url` and the stat of exactly those bytes, read under file coordination.
    private func contents(of url: URL) throws -> (Data, [String: Any]) {
        var result: (Data, [String: Any])?
        var failure: Error?
        try coordinate(reading: url) { at in
            do {
                let handle = try FileHandle(forReadingFrom: at)
                defer { try? handle.close() }
                guard let s = Self.fstatOf(handle.fileDescriptor) else {
                    throw PluginError(Self.notFound, url.lastPathComponent)
                }
                result = (try handle.readToEnd() ?? Data(), s)
            } catch {
                failure = error
            }
        }
        if let failure { throw Self.mapped(failure, url) }
        guard let result else { throw PluginError(Self.notFound, url.lastPathComponent) }
        return result
    }

    /// `path` as a URL, if it lies inside a granted folder once symlinks are followed; otherwise it throws.
    private func confined(_ path: String) throws -> URL {
        guard path.hasPrefix("/"), !path.contains("\0") else { throw PluginError("", "Forbidden") }
        let real = Self.realPath(URL(fileURLWithPath: path).standardizedFileURL)
        for root in roots.values {
            let r = Self.realPath(root.standardizedFileURL)
            if real == r || real.hasPrefix(r.hasSuffix("/") ? r : r + "/") {
                return URL(fileURLWithPath: path).standardizedFileURL
            }
        }
        throw PluginError("", "Forbidden")
    }

    /// The path with symlinks resolved through its nearest existing ancestor.
    private static func realPath(_ url: URL) -> String {
        var probe = url
        var tail: [String] = []
        while !FileManager.default.fileExists(atPath: probe.path), probe.path != "/" {
            tail.insert(probe.lastPathComponent, at: 0)
            probe = probe.deletingLastPathComponent()
        }
        var out = probe.resolvingSymlinksInPath()
        for part in tail { out.appendPathComponent(part) }
        return out.path
    }

    private func coordinate(reading url: URL, _ body: (URL) -> Void) throws {
        var error: NSError?
        NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: [], error: &error, byAccessor: body)
        if let error { throw Self.mapped(error, url) }
    }

    private func coordinate(writing url: URL, _ body: (URL) -> Void) throws {
        var error: NSError?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forReplacing, error: &error,
                                                         byAccessor: body)
        if let error { throw Self.mapped(error, url) }
    }

    /// A hash of the contents, as the desktop app's `contentVersion`: an edit that keeps the size and date shows.
    private static func version(of bytes: Data) -> String {
        let digest = Data(SHA256.hash(data: bytes)).base64EncodedString()
        let url = digest.replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
        return "sha256:" + url.replacingOccurrences(of: "=", with: "")
    }

    private static func isTemp(_ name: String) -> Bool {
        tempFile.firstMatch(in: name, range: NSRange(name.startIndex..., in: name)) != nil
    }

    private static func tempName(_ name: String) -> String {
        let hex = (0..<8).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
        return ".\(name).\(hex).tmp"
    }

    /// The stat of `path`, following symlinks (through an open descriptor: the name `stat` is taken here).
    private static func statOf(_ path: String) -> [String: Any]? {
        let fd = Darwin.open(path, O_RDONLY | O_CLOEXEC)
        guard fd >= 0 else { return nil }
        defer { Darwin.close(fd) }
        return fstatOf(fd)
    }

    private static func fstatOf(_ fd: Int32) -> [String: Any]? {
        var s = Darwin.stat()
        guard Darwin.fstat(fd, &s) == 0 else { return nil }
        let ms = { (t: timespec) in Double(t.tv_sec) * 1000 + Double(t.tv_nsec) / 1_000_000 }
        let isDir = (s.st_mode & S_IFMT) == S_IFDIR
        return [
            "kind": isDir ? "dir" : "file",
            "size": isDir ? 0 : Double(s.st_size),
            "modified": ms(s.st_mtimespec),
            "created": ms(s.st_birthtimespec),
            "ino": Double(s.st_ino),
        ]
    }

    private static func mapped(_ error: Error, _ url: URL) -> Error {
        let ns = error as NSError
        let missing = (ns.domain == NSCocoaErrorDomain && [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(ns.code))
            || (ns.domain == NSPOSIXErrorDomain && ns.code == Int(ENOENT))
        return missing ? PluginError(notFound, url.lastPathComponent) : error
    }

    private static func message(_ error: Error) -> String {
        if let e = error as? PluginError { return e.code.isEmpty ? e.detail : "\(e.code): \(e.detail)" }
        return error.localizedDescription
    }
}

private struct PluginError: Error {
    let code: String
    let detail: String
    init(_ code: String, _ detail: String) {
        self.code = code
        self.detail = detail
    }
}

/// Hears about changes other apps make inside one folder.
private final class FolderPresenter: NSObject, NSFilePresenter {
    let presentedItemURL: URL?
    let presentedItemOperationQueue = OperationQueue()
    private let onChange: ([URL]) -> Void

    init(_ url: URL, onChange: @escaping ([URL]) -> Void) {
        presentedItemURL = url
        self.onChange = onChange
        presentedItemOperationQueue.maxConcurrentOperationCount = 1
    }

    func presentedSubitemDidChange(at url: URL) { onChange([url]) }
    func presentedSubitemDidAppear(at url: URL) { onChange([url]) }
    func presentedSubitem(at oldURL: URL, didMoveTo newURL: URL) { onChange([oldURL, newURL]) }
    func accommodatePresentedSubitemDeletion(at url: URL, completionHandler: @escaping (Error?) -> Void) {
        onChange([url])
        completionHandler(nil)
    }
}
