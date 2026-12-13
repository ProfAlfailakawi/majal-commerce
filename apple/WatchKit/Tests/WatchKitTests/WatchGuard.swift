import Foundation

/// The scan itself. The kit's own tests and each app's guard test use this same file (the app's NativeTests link to it).
enum WatchGuard {
    static let forbidden: [(String, String)] = [
        ("money", #"(?i)\b(kwd|usd|currency|price|prices|amount|amounts|payment|payments|invoice|checkout)\b|د\.ك|دينار|ريال|درهم|المبلغ|المبالغ|السعر|الأسعار|الدفع|فاتورة"#),
        ("grades and ranking", #"(?i)\b(grade|grades|gpa|ranking|rank)\b|\bscores?\b(?!\s*:)|الدرجات|درجة|المعدل|الترتيب"#),
        ("speech or played sound", #"AVSpeech|AVAudio|AVFoundation|SystemSoundID|AudioServices"#),
        ("loud effect", #"(?i)liveCelebration|celebrat|confetti|siren"#),
        ("network on the wrist", #"URLSession|URLRequest|NWConnection|WKWebView"#),
        ("another haptic engine", #"CoreHaptics|CHHapticEngine"#),
    ]

    static func swiftFiles(under roots: [URL]) throws -> [URL] {
        var out: [URL] = []
        for root in roots {
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: root.path, isDirectory: &isDir) else { continue }
            if !isDir.boolValue { out.append(root); continue }
            let walker = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil)
            while let url = walker?.nextObject() as? URL { if url.pathExtension == "swift" { out.append(url) } }
        }
        return out.sorted { $0.path < $1.path }
    }

    /// The file's code without its comments (a comment may say what the code must never do). String-aware:
    /// `//` inside a string literal (`"//"`, `"https://"`, `#"..//.."#`, `"""` blocks) does not start a comment.
    static func code(of url: URL) throws -> String { strippingComments(try String(contentsOf: url, encoding: .utf8)) }

    static func strippingComments(_ text: String) -> String {
        let c = Array(text.unicodeScalars)
        var out = String.UnicodeScalarView()
        var i = 0
        func has(_ s: String, at k: Int) -> Bool {
            let u = Array(s.unicodeScalars)
            return k + u.count <= c.count && Array(c[k..<k + u.count]) == u
        }
        while i < c.count {
            if has("//", at: i) {
                while i < c.count, c[i] != "\n" { i += 1 }
            } else if has("/*", at: i) {
                var depth = 1
                i += 2
                while i < c.count, depth > 0 {
                    if has("/*", at: i) { depth += 1; i += 2 } else if has("*/", at: i) { depth -= 1; i += 2 } else { i += 1 }
                }
                out.append(" ")
            } else if c[i] == "\"" || c[i] == "#" {
                // A string literal: optional #s, then " or """; it ends at the same quote and #s. Copied untouched.
                var hashes = 0
                var k = i
                while k < c.count, c[k] == "#" { hashes += 1; k += 1 }
                guard k < c.count, c[k] == "\"" else { out.append(c[i]); i += 1; continue }
                let triple = has("\"\"\"", at: k)
                let quote = triple ? "\"\"\"" : "\""
                let close = quote + String(repeating: "#", count: hashes)
                out.append(contentsOf: String(String.UnicodeScalarView(c[i..<k + quote.unicodeScalars.count])).unicodeScalars)
                i = k + quote.unicodeScalars.count
                while i < c.count, !has(close, at: i) {
                    if c[i] == "\\", hashes == 0 || has("\\" + String(repeating: "#", count: hashes), at: i) {
                        out.append(c[i]); i += 1
                        if i < c.count { out.append(c[i]); i += 1 }
                        continue
                    }
                    if !triple, c[i] == "\n" { break }
                    out.append(c[i]); i += 1
                }
                if has(close, at: i) {
                    out.append(contentsOf: close.unicodeScalars)
                    i += close.unicodeScalars.count
                }
            } else {
                out.append(c[i]); i += 1
            }
        }
        return String(out)
    }

    static func violations(under roots: [URL]) throws -> [String] {
        var found: [String] = []
        for file in try swiftFiles(under: roots) {
            let text = try code(of: file)
            for (name, pattern) in forbidden {
                if let r = text.range(of: pattern, options: .regularExpression) {
                    found.append("\(file.lastPathComponent): \(name): \(text[r])")
                }
            }
        }
        return found
    }

    /// File name to the number of code lines that mention `WKInterfaceDevice`.
    static func deviceCallSites(under roots: [URL]) throws -> [String: Int] {
        var out: [String: Int] = [:]
        for file in try swiftFiles(under: roots) {
            let n = try code(of: file).components(separatedBy: "\n").filter { $0.contains("WKInterfaceDevice") }.count
            if n > 0 { out[file.lastPathComponent] = n }
        }
        return out
    }
}
