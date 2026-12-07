import Foundation

// MARK: - The creator's and the supplier's native homes (read only)
//
// The two roles had no native screen. Each now opens on a home that reads what the server already answers
// (the creator's earnings statement; the supplier's profile, offerings and jobs) and leaves every edit to the page,
// one tap away. The answer is kept as loosely typed JSON, so a field the server adds or drops never breaks an older app.
// Pure Foundation: the unit tests (apple/NativeTests) run this very file.

indirect enum MJSON: Codable, Equatable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([MJSON])
    case object([String: MJSON])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let d = try? c.decode(Double.self) { self = .number(d) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([MJSON].self) { self = .array(a) }
        else if let o = try? c.decode([String: MJSON].self) { self = .object(o) }
        else { self = .null }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let d): try c.encode(d)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    subscript(key: String) -> MJSON {
        if case .object(let o) = self { return o[key] ?? .null }
        return .null
    }
    var array: [MJSON] { if case .array(let a) = self { return a }; return [] }
    var string: String? {
        switch self {
        case .string(let s): return s.isEmpty ? nil : s
        case .number(let d): return d == d.rounded() ? String(Int(d)) : String(d)
        default: return nil
        }
    }
    var double: Double? {
        switch self {
        case .number(let d): return d
        case .string(let s): return Double(s)
        default: return nil
        }
    }
    var int: Int? { double.flatMap { $0.isFinite ? Int($0.rounded()) : nil } }
    var bool: Bool? { if case .bool(let b) = self { return b }; return nil }
}

/// Which native home a person gets (the server is still the judge of every read).
enum MRoleHome {
    static func isCreator(role: String?) -> Bool { role == "CREATOR" }
    static func isSupplier(accountType: String?) -> Bool { accountType == "SUPPLIER" }

    static func stage(_ s: String?) -> String {
        switch s ?? "" {
        case "PENDING": return "قيد الانتظار"
        case "APPROVED": return "معتمد"
        case "PAID": return "مدفوع"
        case "REVERSED": return "ملغى"
        default: return s ?? ""
        }
    }
    static func verification(_ s: String?) -> String {
        switch s ?? "" {
        case "VERIFIED": return "موثّق"
        case "PENDING": return "قيد المراجعة"
        case "NEEDS_ACTION": return "يحتاج استكمالاً"
        case "SUSPENDED": return "موقوف"
        case "DRAFT", "UNVERIFIED": return "غير موثّق"
        default: return s ?? "غير موثّق"
        }
    }
    static func offeringStatus(_ s: String?) -> String {
        switch s ?? "" {
        case "ACTIVE": return "فعّال"
        case "PAUSED": return "موقوف"
        case "DRAFT": return "مسوّدة"
        default: return s ?? ""
        }
    }
    static func jobStatus(_ s: String?) -> String {
        switch s ?? "" {
        case "APPROVED": return "منشورة"
        case "PENDING", "SUBMITTED": return "قيد المراجعة"
        case "REJECTED": return "مرفوضة"
        case "CLOSED": return "مغلقة"
        default: return s ?? ""
        }
    }
}
