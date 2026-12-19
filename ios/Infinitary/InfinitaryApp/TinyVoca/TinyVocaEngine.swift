import CoreML
import Foundation
import JavaScriptCore

/// Words and sound for one line, as `TinyVocaSpeech` asks them: a seam so the speech rules are tested with no model.
protocol TinyVocaSynthesizing: AnyObject, Sendable {
    /// 24 kHz mono samples for a line's sentences in the speaker's voice at `speed`. Called on one queue only.
    func line(of sentences: [String], speaker: Int, speed: Float) throws -> TinyVocaLine
}

/// A line made into sound, and the sample each of its sentences begins at.
struct TinyVocaLine: Equatable, Sendable {
    var samples: [Float] = []
    var starts: [Int] = []
}

enum TinyVocaFailure: Error { case silence, notReady(String) }

/// tiny-voca on the phone: the phonemizer in the app's script engine (no web view, no downloaded script), then the sound
/// model in Core ML (`TinyVoca`, vendored from tiny-voca-ane).
final class TinyVocaEngine: TinyVocaSynthesizing, @unchecked Sendable {
    private let context = JSContext()!
    private let model: TinyVoca

    /// Loads the phonemizer's tables and the three models, compiling them on first use and loading every function so
    /// a first line is not made to wait. `folder` is an unpacked package.
    static func prepare(folder: URL, script: URL) async throws -> TinyVocaEngine {
        let model = try await TinyVoca(modelsDirectory: folder)
        let engine = try TinyVocaEngine(folder: folder, script: script, model: model)
        try model.preload()
        _ = try engine.line(of: ["Ready."], speaker: 0, speed: 1)  // i18n-exempt: warm-up text made into sound that is thrown away, never shown
        return engine
    }

    private init(folder: URL, script: URL, model: TinyVoca) throws {
        self.model = model
        var failure: String?
        context.exceptionHandler = { _, error in failure = error?.toString() }
        context.evaluateScript("""
        globalThis.performance ??= { now: () => Date.now() };
        """)
        let utf8: @convention(block) (JSValue) -> String = { String(decoding: Self.bytes($0), as: UTF8.self) }
        context.setObject(utf8, forKeyedSubscript: "__utf8" as NSString)
        // The tables are gzip frames with a plain ten-byte header and an eight-byte trailer; the raw deflate between them is inflated here.
        let gunzip: @convention(block) (JSValue) -> JSValue = { value in
            let packed = Self.bytes(value)
            let raw = (try? (packed.dropFirst(10).dropLast(8) as Data as NSData).decompressed(using: .zlib) as Data) ?? Data()
            return Self.array(raw, JSContext.current())
        }
        context.setObject(gunzip, forKeyedSubscript: "__gunzip" as NSString)
        context.evaluateScript(try String(contentsOf: script, encoding: .utf8))
        let file = try Data(contentsOf: folder.appending(path: "phonemizer.bin"))
        context.objectForKeyedSubscript("__tvLoad").call(withArguments: [Self.array(file, context).objectForKeyedSubscript("buffer")!])
        if context.objectForKeyedSubscript("__tvReady").toBool() != true {
            throw TinyVocaFailure.notReady(failure ?? context.objectForKeyedSubscript("__tvError").toString() ?? "the phonemizer did not load")  // i18n-exempt: a developer's error text, never shown
        }
    }

    func line(of sentences: [String], speaker: Int, speed: Float) throws -> TinyVocaLine {
        var line = TinyVocaLine(), seed: UInt64 = 0
        for sentence in sentences {
            guard let json = context.objectForKeyedSubscript("__tvIds").call(withArguments: [sentence])?.toString(),
                  let utterances = try? JSONDecoder().decode([Utterance].self, from: Data(json.utf8))
            else { throw TinyVocaFailure.notReady("the phonemizer gave no answer") }  // i18n-exempt: a developer's error text, never shown
            line.starts.append(line.samples.count)
            for utterance in utterances {
                line.samples += try model.synthesize(tokens: utterance.ids, stress: utterance.stress, voice: speaker, speed: speed, seed: seed)
                seed += 1
            }
        }
        // The model's sound can peak above full scale. The whole line is brought down together, so its sentences stay as
        // loud as each other.
        line.samples = Host.limitPeak(line.samples)
        return line
    }

    private struct Utterance: Decodable { let ids: [Int]; let stress: [Int] }

    private static func bytes(_ value: JSValue) -> Data {
        let context = value.context.jsGlobalContextRef!, object = value.jsValueRef!
        let count = JSObjectGetTypedArrayByteLength(context, object, nil), start = JSObjectGetTypedArrayByteOffset(context, object, nil)
        guard count > 0, let base = JSObjectGetTypedArrayBytesPtr(context, object, nil) else { return Data() }
        return Data(bytes: base.advanced(by: start), count: count)
    }

    private static func array(_ data: Data, _ context: JSContext) -> JSValue {
        let memory = UnsafeMutableRawPointer.allocate(byteCount: max(data.count, 1), alignment: 16)
        data.copyBytes(to: memory.assumingMemoryBound(to: UInt8.self), count: data.count)
        let made = JSObjectMakeTypedArrayWithBytesNoCopy(context.jsGlobalContextRef, kJSTypedArrayTypeUint8Array, memory, data.count, { pointer, _ in pointer?.deallocate() }, nil, nil)
        return JSValue(jsValueRef: made, in: context)
    }
}
