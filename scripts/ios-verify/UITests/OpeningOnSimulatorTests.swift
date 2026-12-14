import UIKit
import XCTest

/// Drives the real Narrow Gate Fitness app in the iOS Simulator (WKWebView, loading the full web app) and saves
/// screenshots to $SHOTS_DIR (passed as TEST_RUNNER_SHOTS_DIR), named "<step>-<milliseconds>.jpg" for
/// scripts/ios-verify/contact-sheet.py, which checks what each filmed step showed.
///
/// The opening shows the gate with its door shut and waits: nothing ends it by itself. Tapping the door (a button
/// labelled "Open the narrow gate", laid over the door leaf) or Enter Narrow Gate swings the door open (1.6 s), holds
/// on the open, lit doorway (0.95 s), then the camera moves into the light and the app appears (1.2 s): about 3.75 s. So the checks are not timed against the opening: the door's
/// button is static and always in the accessibility tree while the gate waits, and is found there. (Enter Narrow
/// Gate rises in with an animated visibility, which WebKit does not report to the accessibility tree, so it is found
/// on a screenshot.) On a shared CI simulator a screenshot call takes 0.2–3 s and decoding one up to a second more,
/// so a film captures at the pace of the call alone and decodes in the background.
/// Tests run in name order.
final class OpeningOnSimulatorTests: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "com.narrowgatefitness.app")

    /// Where a screenshot last showed Enter Narrow Gate, in points (test0's film runs before test1).
    nonisolated(unsafe) private static var enterPoint: CGPoint?

    /// XCUITest waits for the app to be idle (no animations) before and after each tap; the waiting gate still has
    /// motes of dust drifting in its light, so on a slow CI simulator that wait could hold a tap for seconds. Taps go
    /// through straight away instead (XCUITest's own method, emptied).
    override class func setUp() {
        super.setUp()
        guard let process = NSClassFromString("XCUIApplicationProcess") else { return }
        let twoFlags: @convention(block) (AnyObject, Bool, Bool) -> Void = { _, _, _ in }
        let oneFlag: @convention(block) (AnyObject, Bool) -> Void = { _, _ in }
        for (name, block) in [("waitForQuiescenceIncludingAnimationsIdle:isPreEvent:", unsafeBitCast(twoFlags, to: AnyObject.self)),
                              ("waitForQuiescenceIncludingAnimationsIdle:", unsafeBitCast(oneFlag, to: AnyObject.self))] {
            if let method = class_getInstanceMethod(process, NSSelectorFromString(name)) {
                method_setImplementation(method, imp_implementationWithBlock(block))
                print("GATECHECK taps no longer wait for the app to be idle (\(name))")
            }
        }
    }

    private lazy var shotsDir: URL = {
        let base = ProcessInfo.processInfo.environment["SHOTS_DIR"] ?? NSTemporaryDirectory()
        let dir = URL(fileURLWithPath: base)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    override func setUp() {
        super.setUp()
        _ = shotsDir
    }

    private func ms(since start: Date) -> Int { Int(Date().timeIntervalSince(start) * 1000) }

    /// One filmed frame: a 134-pixel-wide RGBA copy for measurements (made from the 402 px JPEG saved for the
    /// contact sheet, so the screenshot is decoded once), the screen size in points, when the capture began and
    /// what it cost (the call, and the whole frame).
    private struct Frame {
        let px: [UInt8]
        let w: Int
        let h: Int
        let size: CGSize
        let at: Date
        let capture: TimeInterval
        let total: TimeInterval
    }

    // A film: captures on the test's thread at the pace of the screenshot call, decoded and saved on this queue.
    private let filmQueue = DispatchQueue(label: "gatecheck.film", qos: .userInitiated)
    private let filmGroup = DispatchGroup()
    private let filmLock = NSLock()
    private var filmed: [Frame] = []

    /// Decodes a screenshot once: saves it 402 px wide (JPEG) and measures it.
    private func process(_ screenshot: XCUIScreenshot, name: String, began: Date, capture: TimeInterval) -> Frame {
        let image = screenshot.image
        let points = image.size
        let size = CGSize(width: 402, height: (402 * points.height / points.width).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
            ctx.cgContext.interpolationQuality = .low
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        try? small.jpegData(compressionQuality: 0.85)?.write(to: shotsDir.appendingPathComponent("\(name).jpg"))
        let (px, w, h) = pixels(small)
        return Frame(px: px, w: w, h: h, size: points, at: began, capture: capture, total: Date().timeIntervalSince(began))
    }

    /// Takes a screenshot and processes it here and now; `attach` also keeps the full one in the test result.
    @discardableResult
    private func shot(_ name: String, attach: Bool = false) -> Frame {
        let began = Date()
        let screenshot = XCUIScreen.main.screenshot()
        let capture = Date().timeIntervalSince(began)
        if attach {
            let attachment = XCTAttachment(screenshot: screenshot)
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        return process(screenshot, name: name, began: began, capture: capture)
    }

    /// Takes a screenshot now and processes it in the background; `frames()` collects the film in capture order.
    @discardableResult
    private func film(_ name: String) -> (at: Date, capture: TimeInterval) {
        let began = Date()
        let screenshot = XCUIScreen.main.screenshot()
        let capture = Date().timeIntervalSince(began)
        filmQueue.async(group: filmGroup) { [self] in
            let frame = process(screenshot, name: name, began: began, capture: capture)
            filmLock.lock()
            filmed.append(frame)
            filmLock.unlock()
        }
        return (began, capture)
    }

    /// The frames processed so far, without waiting.
    private func peek() -> [Frame] {
        filmLock.lock()
        defer { filmLock.unlock() }
        return filmed
    }

    /// Waits for the film to be processed and returns it, in capture order.
    private func frames() -> [Frame] {
        filmGroup.wait()
        return peek()
    }

    private func resetFilm() {
        filmGroup.wait()
        filmLock.lock()
        filmed = []
        filmLock.unlock()
    }

    private func stamp(_ step: String, _ start: Date) -> String { String(format: "%@-%05d", step, ms(since: start)) }

    private func labelled(_ text: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    private func launch() -> Date {
        let before = Date()
        app.launch()
        print("GATECHECK launch() returned after \(ms(since: before)) ms")
        return Date()
    }

    /// A 134-pixel-wide RGBA copy of an image, for quick measurements.
    private func pixels(_ image: UIImage) -> ([UInt8], Int, Int) {
        let w = 134
        guard let cg = image.cgImage else { return ([], w, 0) }
        let h = Int((CGFloat(w) * CGFloat(cg.height) / CGFloat(cg.width)).rounded())
        var px = [UInt8](repeating: 0, count: w * h * 4)
        px.withUnsafeMutableBytes { buffer in
            guard let ctx = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return }
            ctx.interpolationQuality = .low
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        return (px, w, h)
    }

    /// Average brightness (0–255) of a box given as fractions of the screen.
    private func brightness(_ f: Frame, x: ClosedRange<Double> = 0...1, y: ClosedRange<Double> = 0...1) -> Double {
        guard f.h > 0 else { return 0 }
        var sum = 0, n = 0
        for row in Int(Double(f.h) * y.lowerBound)..<max(Int(Double(f.h) * y.upperBound), 1) {
            for col in Int(Double(f.w) * x.lowerBound)..<max(Int(Double(f.w) * x.upperBound), 1) {
                let i = (row * f.w + col) * 4
                sum += (Int(f.px[i]) * 299 + Int(f.px[i + 1]) * 587 + Int(f.px[i + 2]) * 114) / 1000
                n += 1
            }
        }
        return n > 0 ? Double(sum) / Double(n) : 0
    }

    /// The doorway, the same box as contact-sheet.py.
    private func doorway(_ f: Frame) -> Double { brightness(f, x: 0.38...0.62, y: 0.22...0.55) }

    /// The launch screen, the blank web view or the opening's first dark moments (same test as contact-sheet.py).
    private func dark(_ f: Frame) -> Bool { brightness(f) < 15 && doorway(f) < 40 }

    /// The launch screen or the empty web view, before the page has painted: near-black (about 9–12) with at most
    /// the small launch logo in the centre. The opening's first frame is pure black (about 5), and its logo, verse
    /// and door are brighter, so the first frame that is not blank is the opening's first frame.
    private func blank(_ f: Frame) -> Bool {
        let screen = brightness(f)
        return screen >= 8 && screen <= 13.5 && doorway(f) < 40
    }

    /// The door is open with its light: the doorway is bright, the screen isn't white.
    private func gateOpen(_ f: Frame) -> Bool { doorway(f) > 140 && brightness(f) < 100 }

    /// The camera is moving into the light, or the light fills the screen.
    private func inTheLight(_ f: Frame) -> Bool { brightness(f) > 120 }

    /// The welcome page, beyond the gate: dark with soft light from above, the brand, the verse and the two buttons, and
    /// no doorway of its own (the opening is the only gate), so its centre is about as dim as the rest (about 23 overall
    /// and 26–35 in the centre on iPhone sizes, measured; same bands as contact-sheet.py). The opening's first frames
    /// (logo and verse, the door still shut) fall in the same band, so the checks go by order and by the run of frames
    /// the film ends on, never by a single frame.
    private func welcome(_ f: Frame) -> Bool {
        let screen = brightness(f), d = doorway(f)
        return screen >= 16 && screen < 42 && d >= 16 && d < 62
    }

    /// Moves this step's screenshots and notes from an earlier attempt (Xcode retries a failed test) into
    /// earlier-attempts/, where the contact sheet ignores them but the artifact keeps them.
    private func clear(_ prefixes: String...) {
        let files = (try? FileManager.default.contentsOfDirectory(atPath: shotsDir.path)) ?? []
        let keep = shotsDir.appendingPathComponent("earlier-attempts", isDirectory: true)
        let tag = Int(Date().timeIntervalSince1970) % 100_000
        for f in files where prefixes.contains(where: { f.hasPrefix($0 + "-") }) {
            try? FileManager.default.createDirectory(at: keep, withIntermediateDirectories: true)
            try? FileManager.default.moveItem(at: shotsDir.appendingPathComponent(f), to: keep.appendingPathComponent("\(tag)-\(f)"))
        }
    }

    /// The opening is on screen with its door shut (waiting): not the blank launch, not dark, the doorway not lit.
    private func waitingGate(_ f: Frame) -> Bool { !blank(f) && !dark(f) && !gateOpen(f) && !inTheLight(f) }

    /// Where Enter Narrow Gate is, in points, if the frame shows the waiting gate (door shut) with the button shown:
    /// a wide, solid gold shape in the lower part of the screen.
    private func enterButton(in f: Frame) -> CGPoint? {
        guard waitingGate(f), f.h > 0 else { return nil }
        var rows: [(y: Int, centre: Double)] = []
        for y in Int(Double(f.h) * 0.55)..<Int(Double(f.h) * 0.98) {
            var best = (start: 0, length: 0), run = 0
            for x in 0..<f.w {
                let i = (y * f.w + x) * 4
                let (r, g, b) = (Int(f.px[i]), Int(f.px[i + 1]), Int(f.px[i + 2]))
                let gold = r > 140 && g > 100 && b * 4 < g * 3 && r > b + 60
                run = gold ? run + 1 : 0
                if run > best.length { best = (x - run + 1, run) }
            }
            if best.length >= 22 { rows.append((y, Double(best.start) + Double(best.length) / 2)) }
        }
        guard rows.count >= 3 else { return nil }
        let x = rows.map(\.centre).reduce(0, +) / Double(rows.count) * f.size.width / Double(f.w)
        let y = Double(rows.map(\.y).reduce(0, +)) / Double(rows.count) * f.size.height / Double(f.h)
        return CGPoint(x: x, y: y)
    }

    private func median(_ values: [TimeInterval]) -> TimeInterval {
        let sorted = values.sorted()
        return sorted.isEmpty ? 0 : sorted[sorted.count / 2]
    }

    /// The frame kinds of a film in order, with repeats collapsed (for the log and the order checks).
    private func frameKinds(_ film: [Frame]) -> [String] {
        var out: [String] = []
        for f in film {
            let k = inTheLight(f) ? "light" : gateOpen(f) ? "gate-open" : welcome(f) ? "welcome" : dark(f) ? "dark" : "other"
            if k != "other", out.last != k { out.append(k) }
        }
        return out
    }

    /// True when `b` comes after `a` in the sequence.
    private func after(_ seq: [String], _ a: String, _ b: String) -> Bool {
        guard let i = seq.firstIndex(of: a) else { return false }
        return seq[(i + 1)...].contains(b)
    }

    /// Taps an element at its centre without XCUITest's hittability check (the door's button is transparent).
    private func tapCentre(_ element: XCUIElement) {
        element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }

    func test0_freshLaunchWaitsAtTheShutDoorThenTheDoorLeadsIn() throws {
        continueAfterFailure = true
        clear("0", "0w")
        resetFilm()
        let start = launch()
        let door = app.buttons["Open the narrow gate"]
        // The page can take a few seconds to show on a CI simulator (over a minute on a slow one).
        guard door.waitForExistence(timeout: 90) else {
            shot("0-no-opening", attach: true)
            XCTFail("the opening (the door's button) never appeared within 90 s of launch")
            return
        }
        let shownAt = Date()
        print("GATECHECK fresh launch: the door's button was in the accessibility tree \(ms(since: start)) ms after launch")
        // Left alone for 8 s, it must still be waiting at the shut door: the door never opens by itself.
        while Date().timeIntervalSince(shownAt) < 8 { film(stamp("0w-waiting", start)) }
        let waiting = frames()
        print(String(format: "GATECHECK left alone: %d frames in 8 s (a screenshot call takes %.1f s here, median)", waiting.count, median(waiting.map(\.capture))))
        XCTAssertFalse(waiting.isEmpty, "no frame could be taken while the gate waited")
        XCTAssertFalse(waiting.contains(where: { gateOpen($0) || inTheLight($0) }), "the door opened (or the camera moved into the light) without a tap: \(frameKinds(waiting).joined(separator: " > "))")
        // A shut-door frame is about as bright as the welcome page, so waiting is proved by the accessibility tree and by
        // the absence of open-door and light frames, never by brightness alone.
        XCTAssertTrue(app.buttons["Skip intro"].exists, "the opening ended by itself within 8 s")
        XCTAssertTrue(door.exists, "the door's button is gone 8 s after the gate appeared, with no tap")
        XCTAssertFalse(labelled("Start free").exists, "the welcome page appeared without a tap")
        for f in waiting.reversed() {
            if let p = enterButton(in: f) { Self.enterPoint = p; break }
        }
        if let p = Self.enterPoint { print(String(format: "GATECHECK Enter Narrow Gate is at (%.0f, %.0f) pt", p.x, p.y)) }
        shot("0w-final", attach: true)

        // Tap the door: it opens on its hinge, holds open with its light, then the camera moves into the light, then
        // the welcome page (about 3.75 s; filmed for 5.5 s).
        resetFilm()
        tapCentre(door)
        let tap = Date()
        while Date().timeIntervalSince(tap) < 5.5 { film(stamp("0-door", tap)) }
        let doorFilm = frames()
        let seq = frameKinds(doorFilm)
        print("GATECHECK after tapping the door: \(seq.joined(separator: " > "))")
        // As contact-sheet.py checks it, whatever the pace: the film's last frame is the welcome page.
        XCTAssertEqual(doorFilm.last.flatMap { frameKinds([$0]).first }, "welcome", "after the tap, the film did not end on the welcome page")
        let slowest = median(doorFilm.map(\.capture))
        if slowest <= 0.6 {
            // The same rule as contact-sheet.py's step "0": the door open with its light, then the light filling the
            // screen, then the welcome page (the open doorway now holds for most of a second, so it is always filmed).
            XCTAssertTrue(after(seq, "gate-open", "light"), "after the tap, the door did not open (with its light) before the light filled the screen")
            XCTAssertTrue(after(seq, "light", "welcome"), "after the tap, the welcome page did not follow the light")
        } else {
            // Too slow a machine to catch the 1.6 s swing and the 1 s of light frame by frame: the accessibility tree
            // shows the tap led in, and the swing is checked frame by frame in WebKit.
            let note = String(format: "the door's swing could not be filmed after the tap: a screenshot call took %.1f s (median); the accessibility tree shows the tap led in, and the swing is checked frame by frame in WebKit", slowest)
            print("GATECHECK \(note)")
            try? note.write(to: shotsDir.appendingPathComponent("0-nolight.txt"), atomically: true, encoding: .utf8)
        }
        XCTAssertFalse(app.buttons["Open the narrow gate"].exists, "the door's button is still there 5.5 s after the tap")
        XCTAssertFalse(app.buttons["Skip intro"].exists, "the opening is still showing 5.5 s after the tap")
        XCTAssertTrue(labelled("Start free").waitForExistence(timeout: 5), "the welcome page did not appear after the door was tapped")
        shot("0-door-final", attach: true)
    }

    func test1_enterNarrowGatePlaysTheDoorThenMovesIntoTheLight() throws {
        continueAfterFailure = true
        clear("1", "1w")
        resetFilm()
        let start = launch()
        let door = app.buttons["Open the narrow gate"]
        guard door.waitForExistence(timeout: 90) else {
            shot("1-no-opening", attach: true)
            XCTFail("the opening (the door's button) never appeared within 90 s of launch")
            return
        }
        // No hurry: the gate waits. Enter Narrow Gate rises in at 2.15 s; give it time, then find it on a screenshot.
        sleep(4)
        var point: CGPoint?
        var screen = CGSize(width: 402, height: 874)
        for _ in 0..<5 {
            let f = shot(stamp("1w-before-enter", start))
            if f.size.width > 0 { screen = f.size }
            if let p = enterButton(in: f) { point = p; break }
        }
        let target = point ?? Self.enterPoint ?? CGPoint(x: screen.width / 2, y: screen.height * 0.912)
        let source = point != nil ? "seen just now" : Self.enterPoint != nil ? "where the fresh launch showed it" : "the layout's usual place"
        XCTAssertTrue(door.exists, "the gate stopped waiting before Enter was pressed")
        print(String(format: "GATECHECK pressing Enter Narrow Gate at (%.0f, %.0f) pt (%@)", target.x, target.y, source))
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: target.x, dy: target.y)).tap()
        let tap = Date()
        resetFilm()
        while Date().timeIntervalSince(tap) < 5.5 { film(stamp("1-enter", tap)) }
        let after = frames()
        let seq = frameKinds(after)
        print("GATECHECK after Enter Narrow Gate: \(seq.joined(separator: " > "))")
        // As contact-sheet.py checks it, whatever the pace: the film's last frame is the welcome page.
        XCTAssertEqual(after.last.flatMap { frameKinds([$0]).first }, "welcome", "after Enter, the film did not end on the welcome page")
        // Enter plays the door (it is not a skip): the door is seen open with its light, then the welcome page.
        let slowest = median(after.map(\.capture))
        if slowest <= 0.6 {
            // The same rule as contact-sheet.py's step "1".
            XCTAssertTrue(seq.contains("gate-open"), "Enter Narrow Gate did not open the door (no frame of the door open with its light)")
            XCTAssertTrue(self.after(seq, "gate-open", "welcome"), "the welcome page did not follow the open door")
        } else {
            let note = String(format: "the door's swing after Enter could not be filmed: a screenshot call took %.1f s (median); the accessibility tree shows Enter led in, and the swing is checked frame by frame in WebKit", slowest)
            print("GATECHECK \(note)")
            try? note.write(to: shotsDir.appendingPathComponent("1-nolight.txt"), atomically: true, encoding: .utf8)
        }
        XCTAssertFalse(app.buttons["Skip intro"].exists, "the opening is still showing 5.5 s after Enter")
        XCTAssertTrue(labelled("Start free").waitForExistence(timeout: 5), "the welcome page did not appear after Enter")
        shot("1-enter-final", attach: true)
    }

    func test2_relaunchReplaysTheOpeningReturningFromTheBackgroundDoesNotAndAWaitingGateKeepsWaiting() throws {
        continueAfterFailure = true
        clear("2")
        _ = launch()
        let skip = app.buttons["Skip intro"]
        guard skip.waitForExistence(timeout: 90) else {
            shot("2-no-skip", attach: true)
            XCTFail("the opening did not replay on a fresh launch")
            return
        }
        // Wait for the verse (it fades in at 1.7 s).
        let verse = labelled("small is the gate and narrow the way")
        XCTAssertTrue(verse.waitForExistence(timeout: 4), "Matthew 7:13–14 is not on screen")
        // The gate waits, so the press can't race an end of its own.
        film("2-relaunch")
        skip.tap()
        sleep(1)
        XCTAssertFalse(app.buttons["Skip intro"].exists, "Skip intro did not close the opening")
        // A saturated simulator can take several seconds more to show the page.
        XCTAssertTrue(labelled("Start free").waitForExistence(timeout: 15), "the welcome page did not appear after Skip intro")
        _ = frames()
        shot("2-after-skip", attach: true)
        // Home screen and back: the app resumes where it was, without the opening.
        XCUIDevice.shared.press(.home)
        sleep(2)
        app.activate()
        sleep(2)
        XCTAssertFalse(app.buttons["Skip intro"].exists, "the opening replayed when the app came back from the background")
        shot("2-resumed", attach: true)

        // Leaving the app while the gate waits: coming back after more than a second, it is still waiting at the shut
        // door (only a tap, Enter, Skip or Escape ends it), and the door still leads in.
        _ = launch()
        let door = app.buttons["Open the narrow gate"]
        XCTAssertTrue(door.waitForExistence(timeout: 90), "the opening did not replay on a fresh launch")
        XCUIDevice.shared.press(.home)
        sleep(2)
        app.activate()
        sleep(2)
        XCTAssertTrue(door.exists, "the waiting gate was gone after the app came back from the background, with no tap")
        XCTAssertTrue(app.buttons["Skip intro"].exists, "the opening ended by itself while the app was in the background")
        XCTAssertFalse(labelled("Start free").exists, "the welcome page appeared without a tap after the app came back")
        shot("2-away-while-waiting", attach: true)
        tapCentre(door)
        XCTAssertTrue(labelled("Start free").waitForExistence(timeout: 15), "the welcome page did not appear after the door was tapped")
        XCTAssertFalse(app.buttons["Open the narrow gate"].exists, "the door's button is still there after the door was tapped")
        shot("2-door-after-return", attach: true)
    }
}
