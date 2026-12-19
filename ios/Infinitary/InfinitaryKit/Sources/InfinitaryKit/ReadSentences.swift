import Foundation
import NaturalLanguage

/// The sentences of a line read aloud, which the screen lights one at a time as they are said (docs/ios.md, "The sentence
/// being said"). Places in a line are UTF-16 offsets, the unit both the speech engine and the body's script count in.
public enum ReadSentences {
    /// The line's sentences in order, without the spaces around them. A line with no sentence end in it is one sentence,
    /// and a list's own number goes with the words it numbers.
    public static func ranges(in line: String) -> [Range<Int>] {
        let tokenizer = NLTokenizer(unit: .sentence)
        tokenizer.string = line
        var found: [Range<Int>] = []
        var number: Int?
        tokenizer.enumerateTokens(in: line.startIndex..<line.endIndex) { token, _ in
            let words = line[token]
            guard let first = words.firstIndex(where: { !$0.isWhitespace }), let last = words.lastIndex(where: { !$0.isWhitespace })
            else { return true }
            let start = number ?? first.utf16Offset(in: line), end = line.index(after: last).utf16Offset(in: line)
            number = nil
            if words.contains(where: \.isLetter) || token.upperBound == line.endIndex { found.append(start..<end) } else { number = start }
            return true
        }
        return found
    }

    /// The sentence a place in the line belongs to: the last one that starts at or before it, else the first.
    public static func sentence(at offset: Int, of sentences: [Range<Int>]) -> Range<Int>? {
        sentences.last { $0.lowerBound <= offset } ?? sentences.first
    }

    /// Where `said`, a stretch of `line`, stands in `words`, the words on the screen the line was made from. A line is those
    /// words as they are, or with each run of spaces and line breaks folded to one space and none at the ends. Nil when the
    /// line was not made from these words, so a light never falls on words that are not being said.
    public static func range(of said: Range<Int>, in line: String, shownAs words: String) -> Range<String.Index>? {
        if line == words { return Range(NSRange(location: said.lowerBound, length: said.count), in: words) }
        var at = 0, start: String.Index?, end: String.Index?, gap = false
        var rest = line[...]
        for index in words.indices {
            let character = words[index]
            if character.isWhitespace { gap = at > 0; continue }
            if gap {
                guard rest.first == " " else { return nil }
                rest.removeFirst(); at += 1; gap = false
            }
            guard rest.first == character else { return nil }
            rest.removeFirst()
            if at >= said.lowerBound, at < said.upperBound {
                start = start ?? index
                end = words.index(after: index)
            }
            at += character.utf16.count
        }
        guard rest.isEmpty, let start, let end else { return nil }
        return start..<end
    }
}
