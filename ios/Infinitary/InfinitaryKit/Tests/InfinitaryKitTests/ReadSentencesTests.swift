import Testing
@testable import InfinitaryKit

/// The captain's ask, "The read aloud should highlight the section being read, sentence per sentence": which stretch of a
/// line is one sentence, and where that stretch stands in the words on the screen. When a sentence is said is
/// `CardReadingTests`'.
struct ReadSentencesTests {
    private func sentences(_ line: String) -> [String] {
        let units = Array(line.utf16)
        return ReadSentences.ranges(in: line).map { String(decoding: units[$0], as: UTF16.self) }
    }

    @Test func aLineIsCutIntoItsSentencesWithoutTheSpacesBetween() {
        #expect(sentences("I fixed the footer. It now stays below the last card! Should I merge it?")
            == ["I fixed the footer.", "It now stays below the last card!", "Should I merge it?"])
        #expect(sentences("Merge") == ["Merge"])
        #expect(sentences("") == [])
    }

    @Test func aPointInsideAWordOrANumberEndsNoSentence() {
        #expect(sentences("Version 1.4.2 is out, e.g. for Dr. Lee. Update soon.") == ["Version 1.4.2 is out, e.g. for Dr. Lee.", "Update soon."])
    }

    @Test func aListsNumberGoesWithTheWordsItNumbers() {
        #expect(sentences("1. Open Settings. 2. Turn it on.") == ["1. Open Settings.", "2. Turn it on."])
        #expect(sentences("It costs 5.") == ["It costs 5."])
    }

    @Test func otherLanguagesAndEmojiKeepTheirOwnPlaces() {
        #expect(sentences("フッターを直しました。マージしますか？") == ["フッターを直しました。", "マージしますか？"])
        #expect(sentences("أصلحت التذييل. هل أدمجه؟") == ["أصلحت التذييل.", "هل أدمجه؟"])
        #expect(sentences("Done 👩🏽‍🚀. Next 🚀 is ready.") == ["Done 👩🏽‍🚀.", "Next 🚀 is ready."])
    }

    private func shown(_ said: String, of line: String, in words: String) -> String? {
        guard let at = line.range(of: said) else { return nil }
        let range = at.lowerBound.utf16Offset(in: line)..<at.upperBound.utf16Offset(in: line)
        return ReadSentences.range(of: range, in: line, shownAs: words).map { String(words[$0]) }
    }

    @Test func aSentenceIsFoundInTheWordsOnTheScreenWhoseBreaksTheLineFolded() {
        let words = "  Done 🚀.\n\nThe footer\nmoved.  Merge it?\n", line = "Done 🚀. The footer moved. Merge it?"
        #expect(shown("Done 🚀.", of: line, in: words) == "Done 🚀.")
        #expect(shown("The footer moved.", of: line, in: words) == "The footer\nmoved.")
        #expect(shown("Merge it?", of: line, in: words) == "Merge it?")
        // Words said as they are written, breaks and all.
        #expect(shown("The footer", of: words, in: words) == "The footer")
    }

    @Test func wordsTheLineWasNotMadeFromAreNeverLit() {
        let line = "The footer moved. Merge it?"
        #expect(shown("Merge it?", of: line, in: "The header moved. Merge it?") == nil)
        #expect(shown("Merge it?", of: line, in: "The footer moved. Merge it? Now.") == nil)
        #expect(shown("Merge it?", of: line, in: "The footer moved.") == nil)
        #expect(shown("The footer moved.", of: line, in: "The footer moved.") == nil)
        #expect(ReadSentences.range(of: 0..<99, in: line, shownAs: line) == nil)
    }
}
