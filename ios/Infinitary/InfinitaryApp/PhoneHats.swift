import InfinitaryKit
import SwiftUI
import UIKit

/// Cursorless hats on the phone (docs/hats.md, "On the iPhone"): a hat over one letter of each word in frame, drawn in
/// a window of its own over the app, and hat mode from a hardware keyboard. The phone follows the computer's
/// Cursorless row, so its Settings switch and the computer's are one; without the row, as on a computer that does
/// not list `hats-settings` or in the sample, no hat is drawn and nothing is read.
@MainActor @Observable final class PhoneHats {
    /// A hat placed in the window: where its letter sits and the box of its word, in window points.
    struct Placed: Identifiable, Equatable {
        let id: String
        let hat: PhoneHat
        let center: CGPoint
        let box: CGRect
        let size: CGFloat
        let lift: CGFloat
    }

    private(set) var placed: [Placed] = []
    private(set) var taking: PhoneHatTaking?
    private(set) var status: PhoneHatStatus?
    private(set) var notice: String?
    /// The word a take lit where iOS gives no selection, for a moment.
    private(set) var lit: CGRect?
    /// Whether hats show; Show or hide hats turns this alone, and leaves Cursorless on.
    private(set) var showing = false
    private(set) var row: PhoneHatsRow?
    @ObservationIgnored private var separators: PhoneJSON?
    /// How many times hats were placed over a reading, so a test can wait for a placing after the frame changed.
    private(set) var placings = 0
    /// Takes and follows a card's page has not answered yet, so a test can wait for the page to act.
    private(set) var inCard = 0
    /// The icons the placed reading left without hats, in window points, so a test can see which icons it found.
    private(set) var icons: [CGRect] = []

    var active: Bool { row?.enabled == true && showing }

    @ObservationIgnored private let engine: PhoneHatsEngine?
    @ObservationIgnored private weak var window: UIWindow?
    @ObservationIgnored private var overlay: UIWindow?
    @ObservationIgnored private var watch: PhoneHatsWatch?
    @ObservationIgnored private var scanning = false
    @ObservationIgnored private var again = false
    /// Hat mode started while no hat was placed, as between a frame that moved and its next reading, or the frame moved
    /// under it, so the next reading places hats for it and the keys typed meanwhile wait for them, as the desktop holds
    /// them for a fresh read.
    @ObservationIgnored private var awaiting = false
    @ObservationIgnored private var held: [PhoneHatPress] = []
    /// How many times the keyboard said it would move the frame, so a reading begun before it is dropped.
    @ObservationIgnored private var moves = 0
    @ObservationIgnored private var lastThumb: PhoneHatsThumb?
    @ObservationIgnored private var lines: [PhoneHatsReading.Line] = []
    /// The message box that had focus as hat mode started, which bring writes into.
    @ObservationIgnored private weak var returnBox: UITextView?
    @ObservationIgnored private var noticeTask: Task<Void, Never>?
    @ObservationIgnored private var litTask: Task<Void, Never>?

    static let script = Bundle.main.url(forResource: "HatsEngine.generated", withExtension: "js")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    init() {
        engine = Self.script.flatMap { PhoneHatsEngine(script: $0) }
    }

    // MARK: - The row and the window

    /// The computer's row as it stands now; nil when the computer keeps none.
    func follow(_ raw: PhoneJSON?, keeps: Bool) {
        guard let engine else { return }
        let next = keeps && raw != nil ? engine.row(raw) : nil
        guard next != row else { return }
        let turnedOn = next?.enabled == true && row?.enabled != true
        row = next
        // Turning Cursorless on starts as Show hats at start says, as VS Code does at launch.
        if next?.enabled != true { showing = false; taking = nil; awaiting = false; held = []; engine.forget() }
        else if turnedOn { showing = next?.showOnStart ?? false }
        settle()
    }

    /// The computer's Word separators row as it stands now; nil until it is read and where the computer keeps none. The
    /// frame did not change with it, so the words in frame are read again at once to split them as it says.
    func split(by separators: PhoneJSON?) {
        guard let engine, separators != self.separators else { return }
        self.separators = separators
        engine.configure(separators)
        scan()
    }

    func attach(to window: UIWindow?) {
        guard window !== self.window else { return }
        self.window = window
        watch?.stop()
        watch = nil
        settle()
    }

    /// Shows or hides the hats' window and starts or stops reading the frame, as the row and the toggle say.
    private func settle() {
        guard let window, active else {
            watch?.stop()
            watch = nil
            placed = []
            lines = []
            lastThumb = nil
            overlay?.isHidden = taking == nil && notice == nil
            return
        }
        let shown = overlay ?? makeOverlay(over: window)
        shown.isHidden = false
        dressOverlay()
        if watch == nil {
            watch = PhoneHatsWatch(window: window, changed: { [weak self] in self?.scanIfChanged() },
                                   touched: { [weak self] in self?.touched() }, moving: { [weak self] in self?.keyboardMoving() },
                                   settled: { [weak self] in self?.scan() })
        }
        scan()
    }

    private func makeOverlay(over window: UIWindow) -> UIWindow {
        let made: UIWindow = window.windowScene.map { UIWindow(windowScene: $0) } ?? UIWindow(frame: window.frame)
        made.windowLevel = window.windowLevel + 1
        // The hats never take a touch or a key: the app under them keeps every one.
        made.isUserInteractionEnabled = false
        let host = UIHostingController(rootView: PhoneHatsLayer(hats: self))
        host.view.backgroundColor = .clear
        made.rootViewController = host
        made.isHidden = false
        overlay = made
        return made
    }

    /// The hats' window wears the app window's look, its light or dark and its colour theme, so the status line and
    /// the hats' outline draw in the app's own colours; an appearance changed in the app changes the frame, whose next
    /// placing dresses it again.
    private func dressOverlay() {
        guard let window, let overlay else { return }
        PhoneWindowLook.Marker.Drawn(of: window).apply(to: overlay)
    }

    // MARK: - Reading the frame

    /// Reads the frame again unless it shows what the last reading saw. A frame that moves in hat mode, as when a
    /// hardware key hides the on-screen keyboard, would leave the kept hats beside their words, so hat mode waits for
    /// the hats placed over it and holds the keys typed meanwhile.
    private func scanIfChanged() {
        guard active, let window else { return }
        let thumb = PhoneHatsThumb(window)
        if let thumb, let lastThumb, !thumb.differs(from: lastThumb) { return }
        if taking != nil { awaiting = true }
        scan()
    }

    /// While a finger is down the frame may move under the hats, so they wait until it settles.
    private func touched() {
        guard taking == nil else { return }
        placed = []
    }

    /// The on-screen keyboard is about to move the frame, as a hardware key puts it away between two keys of a hat: a
    /// hat kept over the frame as it was would act where its word no longer is, so the hats go, hat mode holds the keys
    /// typed until a reading places hats over the frame as it is now, and a reading already under way is dropped.
    private func keyboardMoving() {
        guard active else { return }
        moves += 1
        placed = []
        if taking != nil { awaiting = true }
    }

    func scan() {
        guard active, taking == nil || awaiting, let window, let engine, let row else { return }
        if scanning { again = true; return }
        guard let image = PhoneHatsScanner.picture(of: window) else { return }
        scanning = true
        let seen = PhoneHatsThumb(window)
        lastThumb = seen
        let size = window.bounds.size, startMoves = moves
        let icons = window.phoneHatsIconFrames() + PhoneHatIcons.frames(in: window)
        Task { [weak self] in
            let reading = await PhoneHatsScanner.read(image, size: size, icons: icons)
            guard let self else { return }
            self.scanning = false
            // A frame that moved while it was read, such as a list still gliding, would put each hat beside its word,
            // so its reading is dropped with the hats it would replace, and the next look reads the frame again.
            let moved = PhoneHatsThumb(window).map { now in seen.map { now.differs(from: $0) } ?? true } ?? true
            if self.active, self.taking == nil || self.awaiting {
                if moved || self.moves != startMoves || window.bounds.size != reading.size || self.watch?.touching == true {
                    self.placed = []
                }
                else {
                    self.icons = icons
                    self.place(reading, engine: engine, row: row, in: window)
                    self.release()
                }
            }
            if self.again { self.again = false; self.scan() }
        }
    }

    private func place(_ reading: PhoneHatsReading, engine: PhoneHatsEngine, row: PhoneHatsRow, in window: UIWindow) {
        lines = PhoneHatsBoxes.lines(reading.lines, in: window)
        placings += 1
        dressOverlay()
        let at = window.phoneFirstResponder().map { $0.convert(CGPoint(x: $0.bounds.midX, y: $0.bounds.midY), to: window) }
            ?? CGPoint(x: window.bounds.midX, y: window.bounds.midY)
        let hats = engine.allocate(lines.map { PhoneHatsLine(text: $0.text, left: $0.frame.minX, top: $0.frame.minY) },
                                   row: row, at: at)
        placed = hats.compactMap { hat in
            guard let line = lines[safe: hat.line], let center = line.centers[safe: hat.at],
                  let box = line.boxes[safe: hat.at] else { return nil }
            let measured = engine.measure(fontSize: box.height, row: row)
            return Placed(id: "\(hat.line):\(hat.start):\(hat.style):\(hat.grapheme)", hat: hat,
                          center: CGPoint(x: center, y: box.minY), box: box,
                          size: measured.size, lift: measured.lift)
        }
    }

    // MARK: - Keys

    /// Show or hide hats (⌃⌥H): leaves Cursorless on, so hat mode refuses while they are hidden.
    func toggle() {
        guard let engine, row?.enabled == true else { return say(engine?.notice(.off)) }
        showing.toggle()
        if !showing { taking = nil; awaiting = false; held = [] }
        settle()
    }

    /// Hat mode (⌃⌘H): freezes the hats and reads the keys that name one.
    func startTaking() {
        guard let engine, let row else { return }
        guard row.enabled else { return say(engine.notice(.off)) }
        guard showing else { return say(engine.notice(.hidden)) }
        returnBox = PhoneHatsBoxes.box(focusedIn: window)
        notice = nil
        taking = PhoneHatTaking()
        status = engine.status("take", row: row)
        overlay?.isHidden = false
        if placed.isEmpty {
            awaiting = true
            scan()
        }
    }

    /// The keys typed while hat mode waited for hats, now that a reading placed them.
    private func release() {
        guard awaiting else { return }
        awaiting = false
        let presses = held
        held = []
        presses.forEach(press)
    }

    func press(_ press: PhoneHatPress) {
        guard let engine, let row, let taking else { return }
        if awaiting && press.key != "Escape" { return held.append(press) }
        switch engine.step(taking, press: press, hats: placed.map(\.hat)) {
        case .ignore: break
        case .leave: leave()
        case .wait(let next):
            self.taking = next
            if next.action != taking.action { status = engine.status(next.action, row: row) }
        case .none(let next, let words):
            self.taking = next
            say(words)
        case .hat(let index, let action, let writes):
            // The action runs before hat mode ends, so the frame is read again after its edit, never before it.
            let target = placed[safe: index]
            self.taking = nil
            status = nil
            if let target { run(action, writes: writes, on: target) }
            settle()
        }
    }

    private func leave() {
        taking = nil
        status = nil
        awaiting = false
        held = []
        settle()
    }

    private func say(_ words: String?) {
        guard let words, !words.isEmpty else { return }
        notice = words
        dressOverlay()
        overlay?.isHidden = false
        noticeTask?.cancel()
        noticeTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled, let self else { return }
            self.notice = nil
            if !self.active, self.taking == nil { self.overlay?.isHidden = true }
        }
    }

    // MARK: - Actions

    private func run(_ action: String, writes: Bool, on target: Placed) {
        guard let engine, let window else { return }
        let point = CGPoint(x: target.center.x, y: target.box.midY)
        let word = target.hat.word
        let field = PhoneHatsBoxes.field(at: point, in: window)
        let box = field.flatMap { $0 as? UITextView }.flatMap { PhoneHatsBoxes.isMessageBox($0) ? $0 : nil }
        if writes && box == nil { return say(engine.notice(.notEditable)) }
        switch action {
        case "take", "point", "copy":
            if action == "copy" { UIPasteboard.general.string = word }
            if let field {
                guard let range = PhoneHatsBoxes.range(of: word, near: point, in: field) else { return say(engine.notice(.wordMoved)) }
                PhoneHatsBoxes.select(range, in: field)
            } else if action == "take", let body = PhoneHatsBoxes.cardBody(at: point, in: window) {
                inCardBody("take", at: point, of: body, word: word, box: target.box)
            } else {
                light(target.box)
                if action != "copy" { say(engine.notice(.onlyLit)) }
            }
        case "bring":
            guard let into = returnBox, into.window != nil, PhoneHatsBoxes.isMessageBox(into) else { return say(engine.notice(.noTextBox)) }
            _ = into.becomeFirstResponder()
            into.insertText(word)
        case "follow":
            if PhoneHatTargets.press(at: point, in: window) { break }
            if let body = PhoneHatsBoxes.cardBody(at: point, in: window) {
                inCardBody("follow", at: point, of: body, word: word, box: target.box)
            } else {
                say(engine.notice(.nothingToFollow))
            }
        case "chuck", "change":
            guard let box else { return say(engine.notice(.notEditable)) }
            guard var range = PhoneHatsBoxes.range(of: word, near: point, in: box) else { return say(engine.notice(.wordMoved)) }
            // A chuck takes one space after the word with it, as Cursorless does.
            if action == "chuck", let text = box.text as NSString?, NSMaxRange(range) < text.length,
               text.character(at: NSMaxRange(range)) == 0x20 { range.length += 1 }
            PhoneHatsBoxes.select(range, in: box)
            // A replacement takes only the range; iOS's smart delete of a selected word takes the space before it too.
            if let selected = box.selectedTextRange { box.replace(selected, withText: "") }
        default: break
        }
    }

    /// Take or follow over a card body's own words, which its page's hats bridge selects or presses as the desktop's does
    /// (docs/hats.md, "Cards and panels"). A take the page cannot place lights the word, as over words iOS gives no
    /// selection, and a follow with no link or button around the word refuses as anywhere else.
    private func inCardBody(_ action: String, at point: CGPoint, of body: CardBodyView, word: String, box: CGRect) {
        guard let engine, let act = body.onHat, let window else { return }
        let place = body.convert(point, from: window)
        inCard += 1
        Task { [weak self] in
            let result = await act(action, place, word)
            guard let self else { return }
            self.inCard -= 1
            switch (action, result) {
            case (_, "done"): break
            case ("take", _): self.light(box); self.say(engine.notice(.onlyLit))
            case (_, "none"): self.say(engine.notice(.nothingToFollow))
            default: self.say(engine.notice(.wordMoved))
            }
        }
    }

    private func light(_ box: CGRect) {
        lit = box
        litTask?.cancel()
        litTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled else { return }
            self?.lit = nil
        }
    }
}

extension Array {
    subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}
