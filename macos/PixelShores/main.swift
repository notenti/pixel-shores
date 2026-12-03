// Pixel Shores — a live pixel-art wallpaper for macOS.
//
// macOS has no public API for third-party live wallpapers, so like every live-wallpaper app this
// places a borderless, click-through window at desktop level (behind the desktop icons) on every
// display and every Space. The scene engine (Engine.swift, Engine/) builds and animates the place on a
// background queue, and a Metal kernel draws each frame into a layer the window server scales up crisply.
// A menu bar item holds the settings. Build with macos/build.sh.

import Cocoa
import QuartzCore
import ServiceManagement
import IOKit.ps

// MARK: - Settings

let COASTS: [(id: String, name: String, place: String)] = [
    ("maui", "Lava Point", "West Maui"),
    ("riviera", "Riviera Cove", "Ligurian coast"),
    ("caribbean", "Caribbean Pier", "Leeward Antilles"),
    ("maldives", "Lagoon Villas", "Maldives atoll"),
    ("krabi", "Karst Bay", "Andaman Sea"),
    ("oregon", "Haystack Coast", "Pacific Northwest"),
    ("sydney", "Surf Beach", "Eastern Australia"),
    ("seychelles", "Granite Cove", "Seychelles"),
    ("cape", "Penguin Cove", "Cape Peninsula"),
    ("baja", "Desert Coast", "Baja California"),
    ("cyclades", "Cyclades Cove", "Aegean islands"),
    ("iceland", "Black Sand", "South Iceland"),
    ("antarctic", "Ice Coast", "Antarctic Peninsula"),
    ("costarica", "River Mouth", "Pacific Costa Rica"),
    ("cornwall", "Cornish Cove", "Cornwall"),
    ("skeleton", "Skeleton Coast", "Namibia"),
]
// real Hawaiian beaches, drawn from OpenStreetMap layouts (Data/sites.json)
let HAWAII: [(id: String, name: String, place: String)] = [
    ("waikiki", "Waikīkī Beach", "Honolulu · Oʻahu"),
    ("hanauma", "Hanauma Bay", "Southeast Oʻahu"),
    ("lanikai", "Lanikai Beach", "Windward Oʻahu"),
    ("makapuu", "Makapuʻu Beach", "East Oʻahu"),
    ("waimea", "Waimea Bay", "North Shore · Oʻahu"),
    ("pipeline", "ʻEhukai · Pipeline", "North Shore · Oʻahu"),
    ("laniakea", "Laniākea", "North Shore · Oʻahu"),
    ("mokuleia", "Mokulēʻia", "North Shore · Oʻahu"),
    ("kaanapali", "Kāʻanapali Beach", "West Maui"),
    ("napili", "Nāpili Bay", "West Maui"),
    ("makena", "Mākena · Big Beach", "South Maui"),
    ("hookipa", "Hoʻokipa", "North Shore · Maui"),
    ("waianapanapa", "Waiʻānapanapa", "Hāna Coast · Maui"),
]
let WEATHERS: [(id: String, name: String)] = [
    ("auto", "Suits the coast"), ("clear", "Clear"), ("clouds", "Afternoon clouds"), ("marine", "Morning fog"),
    ("overcast", "Overcast"), ("showers", "Passing showers"), ("storm", "Afternoon storm"),
]
let PIXEL_SIZES: [(scale: Int, name: String)] = [(6, "Chunky"), (4, "Standard"), (3, "Fine")]
let FRAME_RATES: [Int] = [4, 6, 10, 15]
let BATTERY_MODES: [(id: String, name: String)] = [
    ("full", "No change"), ("slow", "Slow down (4 fps)"), ("pause", "Pause"),
]

struct Settings {
    private static let d = UserDefaults.standard
    static var coast: String { get { d.string(forKey: "coast") ?? "auto" } set { d.set(newValue, forKey: "coast") } }
    /// "daily" for a new place every day, otherwise a fixed number
    static var seed: String { get { d.string(forKey: "seed") ?? "daily" } set { d.set(newValue, forKey: "seed") } }
    static var weather: String { get { d.string(forKey: "weather") ?? "auto" } set { d.set(newValue, forKey: "weather") } }
    static var scale: Int { get { d.object(forKey: "scale") as? Int ?? 4 } set { d.set(newValue, forKey: "scale") } }
    static var fps: Int { get { d.object(forKey: "fps") as? Int ?? 10 } set { d.set(newValue, forKey: "fps") } }
    /// what to do on battery power: "slow", "pause" or "full"
    static var battery: String { get { d.string(forKey: "battery") ?? "full" } set { d.set(newValue, forKey: "battery") } }
    static var hud: Bool { get { d.bool(forKey: "hud") } set { d.set(newValue, forKey: "hud") } }
    static var fastForward: Bool { get { d.bool(forKey: "fastForward") } set { d.set(newValue, forKey: "fastForward") } }
    /// a day's highlights: the clock races between happenings and slows to real time for each one
    static var reel: Bool { get { d.bool(forKey: "reel") } set { d.set(newValue, forKey: "reel") } }
    /// hidden, for looking at one time of day: `defaults write app.pixelshores.wallpaper hour -float 17.2` holds
    /// the light at that hour (relaunch to apply); `defaults delete app.pixelshores.wallpaper hour` goes back to the clock
    static var hour: Double? { (d.object(forKey: "hour") as? NSNumber)?.doubleValue }

    /// What the engine needs to know (see Engine.set). The size comes from each display.
    static var engineSettings: [String: Any] {
        ["coast": coast, "seed": seed, "weather": weather, "speed": fastForward && !reel ? 720 : 1, "reel": reel,
         "hour": hour.map { NSNumber(value: $0) } ?? NSNull()]
    }
}

// MARK: - Wallpaper window

/// One display's engine and what it shows. Everything but `deliver` is only touched on Engine.queue.
final class Display: @unchecked Sendable {
    var engine: Engine? {
        didSet {
            // the Metal layer the GPU engine draws into, set up on this queue in a transaction of its own
            guard engine != nil, let device = Shader.current?.device else { return }
            CATransaction.begin(); CATransaction.setDisableActions(true)
            metal.device = device
            CATransaction.commit()
        }
    }
    var paused = true
    var wantHud = false
    /// For the timing log: the size of the last drawable drawn into.
    static var lastDrawable = ""
    let metal: CAMetalLayer
    let deliver: @Sendable (Engine.Frame) -> Void

    init(metal: CAMetalLayer, deliver: @escaping @Sendable (Engine.Frame) -> Void) {
        self.metal = metal
        self.deliver = deliver
    }

    func draw(nowMs: Double) {
        guard let e = engine else { return }
        let f = e.frame(nowMs: nowMs, wantHud: wantHud, into: { [metal] w, h in
                // one drawable pixel per art pixel; the window server scales it up
                let size = CGSize(width: w, height: h)
                if metal.drawableSize != size {
                    CATransaction.begin(); CATransaction.setDisableActions(true)
                    metal.drawableSize = size
                    CATransaction.commit()
                }
                guard let d = metal.nextDrawable() else { return nil }
                Display.lastDrawable = "\(d.texture.width)x\(d.texture.height)"
                return (d.texture, d)
            })
        if let f { deliver(f) }
    }
}

/// One timer for every display, so a frame is one wakeup however many displays there are. It stops
/// altogether while nothing is visible. Scene building runs in slices on the same queue between frames.
final class Renderer: @unchecked Sendable {
    static let shared = Renderer()
    private var displays: [Display] = []
    private var timer: DispatchSourceTimer?
    private var fps = 0
    private var working = false

    private static var nowMs: Double { CACurrentMediaTime() * 1000 }

    /// Call on Engine.queue.
    func update(displays: [Display], fps: Int) {
        dispatchPrecondition(condition: .onQueue(Engine.queue))
        self.displays = displays
        let running = fps > 0 && displays.contains { !$0.paused && $0.engine != nil }
        if !running { timer?.cancel(); timer = nil; self.fps = 0; return }
        if timer != nil && fps == self.fps { return }
        timer?.cancel()
        self.fps = fps
        let interval = 1.0 / Double(fps)
        let t = DispatchSource.makeTimerSource(queue: Engine.queue)
        // a little slack lets macOS line this wakeup up with others
        t.schedule(deadline: .now(), repeating: interval, leeway: .milliseconds(max(2, Int(interval * 1000 * 0.05))))
        t.setEventHandler { [weak self] in self?.tick() }
        t.resume()
        timer = t
    }

    // `defaults write app.pixelshores.wallpaper debugTiming -bool true` logs frame rate and cost every 10 s
    private let debugTiming = UserDefaults.standard.bool(forKey: "debugTiming")
    private var statFrames = 0, statMs = 0.0, statStart = 0.0

    private func tick() {
        let now = Renderer.nowMs
        for d in displays where !d.paused { autoreleasepool { d.draw(nowMs: now) } }
        if debugTiming {
            statFrames += 1; statMs += Renderer.nowMs - now
            if statStart == 0 { statStart = now }
            if now - statStart > 10_000 {
                let gpuMB = Double(Shader.current?.device.currentAllocatedSize ?? 0) / 1_048_576
                let line = String(format: "%.1f frames/s, %.2f ms per frame, Metal allocated %.0f MB, drawable %@", Double(statFrames) * 1000 / (now - statStart), statMs / Double(statFrames), gpuMB, Display.lastDrawable)
                UserDefaults.standard.set(line, forKey: "debugTimingLast") // the system log hides NSLog text
                statFrames = 0; statMs = 0; statStart = now
            }
        }
        startWork()
    }

    /// Build new scenes and the next time of day in 12 ms slices, letting frames run in between.
    func startWork() {
        dispatchPrecondition(condition: .onQueue(Engine.queue))
        guard !working, displays.contains(where: { !$0.paused && ($0.engine?.busy ?? false) }) else { return }
        working = true
        Engine.queue.async { self.workSlice() }
    }

    private func workSlice() {
        var more = false
        for d in displays where !d.paused {
            guard let e = d.engine else { continue }
            autoreleasepool {
                switch e.work(budgetMs: 12) {
                case 1: more = true
                case 2: d.draw(nowMs: Renderer.nowMs) // the new scene replaces the old one with its first frame
                default: break
                }
            }
        }
        // a new place builds on its own queue; look again shortly rather than spin while it does
        if more { Engine.queue.asyncAfter(deadline: .now() + 0.05) { self.workSlice() } } else { working = false }
    }
}

@MainActor
final class WallpaperWindow: NSWindow {
    let screenID: CGDirectDisplayID
    private(set) var display: Display!
    /// What shows the scene: a Metal layer the GPU draws into, one drawable pixel per art pixel.
    private let metal = CAMetalLayer()
    private let hudLabel = NSTextField(labelWithString: "")

    init(screen: NSScreen) {
        screenID = (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
        super.init(contentRect: screen.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        setFrame(screen.frame, display: false)
        // just above the system wallpaper, below the desktop icons
        level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)))
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        ignoresMouseEvents = true
        isOpaque = true
        hasShadow = false
        backgroundColor = NSColor(srgbRed: 0x0b / 255.0, green: 0x12 / 255.0, blue: 0x14 / 255.0, alpha: 1)
        isReleasedWhenClosed = false
        animationBehavior = .none

        let view = NSView(frame: NSRect(origin: .zero, size: screen.frame.size))
        view.wantsLayer = true
        view.autoresizingMask = [.width, .height]
        // one art pixel becomes a crisp block of screen pixels
        metal.pixelFormat = .bgra8Unorm
        metal.colorspace = CGColorSpace(name: CGColorSpace.sRGB) // the window server matches it to the display
        metal.framebufferOnly = false // the compute kernel writes the drawable directly
        metal.isOpaque = true
        metal.magnificationFilter = .nearest
        metal.minificationFilter = .nearest
        metal.actions = ["contents": NSNull(), "bounds": NSNull(), "position": NSNull(), "hidden": NSNull()]
        metal.isHidden = true
        view.layer?.addSublayer(metal)
        hudLabel.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
        hudLabel.textColor = NSColor(srgbRed: 0.92, green: 0.95, blue: 0.94, alpha: 1)
        hudLabel.wantsLayer = true
        hudLabel.layer?.backgroundColor = NSColor(srgbRed: 0.04, green: 0.07, blue: 0.08, alpha: 0.72).cgColor
        hudLabel.layer?.cornerRadius = 6
        hudLabel.isHidden = true
        view.addSubview(hudLabel)
        contentView = view

        display = Display(metal: metal, deliver: { [weak self] frame in
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.show(frame) } }
        })
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    /// The art grid for this display at the chosen pixel size.
    private var artSize: (w: Int, h: Int) {
        let px = convertToBacking(NSRect(origin: .zero, size: frame.size)).size, k = Double(Settings.scale)
        return (Int((Double(Int(px.width.rounded())) / k).rounded(.up)), Int((Double(Int(px.height.rounded())) / k).rounded(.up)))
    }

    /// Send the settings to this display's engine, creating it the first time. A new place, weather or size
    /// is built in the background while the old scene keeps animating.
    func configure(hud: Bool) {
        var s = Settings.engineSettings
        let (w, h) = artSize
        s["W"] = w; s["H"] = h
        let d = display!
        Engine.queue.async {
            if d.engine == nil {
                guard let dir = Bundle.main.resourceURL else { return }
                d.engine = Engine(resources: dir)
            }
            d.wantHud = hud
            d.engine?.set(s)
        }
    }

    /// Follow a display that moved or changed resolution without starting over.
    func fit(to screen: NSScreen, hud: Bool) {
        if frame != screen.frame { setFrame(screen.frame, display: true) }
        configure(hud: hud)
    }

    private func show(_ f: Engine.Frame) {
        guard let view = contentView else { return }
        let bounds = view.bounds, dpr = backingScaleFactor
        let px = convertToBacking(NSRect(origin: .zero, size: frame.size)).size
        // whole-number scale, centred; any overflow is cropped by the window edge
        let k = max(1, (px.width / CGFloat(f.width)).rounded())
        let size = CGSize(width: CGFloat(f.width) * k / dpr, height: CGFloat(f.height) * k / dpr)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        let rect = CGRect(x: ((bounds.width - size.width) / 2).rounded(.down), y: ((bounds.height - size.height) / 2).rounded(.down),
                          width: size.width, height: size.height)
        if metal.frame != rect { metal.frame = rect }
        metal.isHidden = false
        CATransaction.commit()
        if let text = f.hud {
            if hudLabel.stringValue != text { hudLabel.stringValue = text }
            hudLabel.sizeToFit()
            hudLabel.frame = NSRect(x: 16, y: 16, width: hudLabel.frame.width + 16, height: hudLabel.frame.height + 12)
            hudLabel.isHidden = false
        } else if !hudLabel.isHidden {
            hudLabel.isHidden = true
        }
    }
}

// MARK: - Power source

/// Whether the Mac runs on its battery, and a notification when that changes (plugged in or out).
enum PowerSource {
    static let changed = Notification.Name("PixelShoresPowerSourceChanged")

    static func onBattery() -> Bool {
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let type = IOPSGetProvidingPowerSourceType(info)?.takeUnretainedValue() else { return false }
        return (type as String) == kIOPMBatteryPowerKey
    }

    static func startWatching() {
        guard let src = IOPSNotificationCreateRunLoopSource({ _ in
            NotificationCenter.default.post(name: PowerSource.changed, object: nil)
        }, nil)?.takeRetainedValue() else { return }
        CFRunLoopAddSource(CFRunLoopGetMain(), src, .defaultMode)
    }
}

// MARK: - App

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var windows: [WallpaperWindow] = []
    private var statusItem: NSStatusItem!
    private var userPaused = false
    private var screensAsleep = false
    private var pendingScreenCheck: DispatchWorkItem?
    private var onBattery = PowerSource.onBattery()

    func applicationDidFinishLaunching(_ notification: Notification) {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = statusItem.button {
            if let img = NSImage(systemSymbolName: "water.waves", accessibilityDescription: "Pixel Shores") {
                img.isTemplate = true
                button.image = img
            } else {
                button.title = "≋"
            }
        }
        let menu = NSMenu()
        menu.delegate = self
        statusItem.menu = menu

        rebuildWindows()

        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        nc.addObserver(self, selector: #selector(powerChanged), name: .NSProcessInfoPowerStateDidChange, object: nil)
        let ws = NSWorkspace.shared.notificationCenter
        ws.addObserver(self, selector: #selector(displaysSlept), name: NSWorkspace.screensDidSleepNotification, object: nil)
        ws.addObserver(self, selector: #selector(displaysWoke), name: NSWorkspace.screensDidWakeNotification, object: nil)
        ws.addObserver(self, selector: #selector(displaysSlept), name: NSWorkspace.sessionDidResignActiveNotification, object: nil)
        ws.addObserver(self, selector: #selector(displaysWoke), name: NSWorkspace.sessionDidBecomeActiveNotification, object: nil)
        ws.addObserver(self, selector: #selector(spaceChanged), name: NSWorkspace.activeSpaceDidChangeNotification, object: nil)
        nc.addObserver(self, selector: #selector(powerChanged), name: ProcessInfo.thermalStateDidChangeNotification, object: nil)
        nc.addObserver(self, selector: #selector(powerChanged), name: PowerSource.changed, object: nil)
        PowerSource.startWatching()
    }

    // MARK: windows

    // MARK: power policy

    /// How fast the wallpaper should run right now, or nil to pause it. Every limit only ever lowers the rate.
    private func targetFPS() -> Int? {
        if userPaused || screensAsleep { return nil }
        var fps = Settings.fps
        if onBattery {
            switch Settings.battery {
            case "pause": return nil
            case "slow": fps = min(fps, 4)
            default: break
            }
        }
        if ProcessInfo.processInfo.isLowPowerModeEnabled { fps = min(fps, 6) }
        switch ProcessInfo.processInfo.thermalState {
        case .critical: return nil
        case .serious: fps = min(fps, 2)
        default: break
        }
        return fps
    }

    private func rebuildWindows() {
        for w in windows {
            NotificationCenter.default.removeObserver(self, name: NSWindow.didChangeOcclusionStateNotification, object: w)
            w.orderOut(nil)
            w.close()
        }
        windows = NSScreen.screens.map { screen in
            let w = WallpaperWindow(screen: screen)
            NotificationCenter.default.addObserver(self, selector: #selector(occlusionChanged(_:)), name: NSWindow.didChangeOcclusionStateNotification, object: w)
            w.configure(hud: Settings.hud)
            w.orderBack(nil)
            return w
        }
        updatePause()
    }

    /// Send the settings to every display's engine. It applies them in place and keeps showing the old
    /// picture while a new scene is built, so the desktop never goes blank.
    private func applySettings() {
        for w in windows { w.configure(hud: Settings.hud) }
        updatePause()
    }

    /// Tell the renderer which displays to draw and how often. A display that is fully covered (a
    /// fullscreen app on top, another Space) is skipped; when none is visible the timer stops.
    private func updatePause() {
        let fps = targetFPS()
        let states = windows.map { ($0.display!, fps == nil || !$0.occlusionState.contains(.visible)) }
        Engine.queue.async {
            for (d, paused) in states {
                if d.paused && !paused { d.engine?.resume() }
                d.paused = paused
            }
            Renderer.shared.update(displays: states.map(\.0), fps: fps ?? 0)
            Renderer.shared.startWork()
        }
    }

    private static func displayID(_ screen: NSScreen) -> CGDirectDisplayID {
        (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
    }

    /// AppKit posts didChangeScreenParameters for much more than a display being added or removed:
    /// HDR headroom changes on XDR displays (brightness, ambient light, waking up), Dock changes and so on,
    /// often dozens of times in a row. Rebuilding on each one replaced every scene and left the desktop
    /// black while the scene was built again, so wait for them to settle and only rebuild when the set of
    /// displays changed. A display that only moved or changed resolution keeps its scene.
    @objc private func screensChanged() {
        pendingScreenCheck?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.applyScreenChange() }
        pendingScreenCheck = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0, execute: work)
    }

    private func applyScreenChange() {
        let screens = NSScreen.screens
        let ids = screens.map(Self.displayID)
        guard ids == windows.map(\.screenID) else {
            NSLog("Pixel Shores: displays changed, rebuilding %d wallpaper window(s)", screens.count)
            rebuildWindows()
            return
        }
        NSLog("Pixel Shores: screen parameters changed, same displays, keeping the scenes")
        for (w, screen) in zip(windows, screens) { w.fit(to: screen, hud: Settings.hud) }
    }
    @objc private func powerChanged() {
        DispatchQueue.main.async { self.onBattery = PowerSource.onBattery(); self.updatePause() }
    }
    @objc private func displaysSlept() { screensAsleep = true; updatePause() }
    @objc private func displaysWoke() { screensAsleep = false; updatePause() }
    @objc private func spaceChanged() { updatePause() }
    @objc private func occlusionChanged(_ n: Notification) { updatePause() }

    // MARK: menu

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let title = NSMenuItem(title: "Pixel Shores \(Self.version)", action: nil, keyEquivalent: "")
        title.isEnabled = false
        menu.addItem(title)
        menu.addItem(.separator())

        let coast = NSMenu()
        coast.addItem(item("Any coast", #selector(pickCoast(_:)), "auto", Settings.coast == "auto"))
        coast.addItem(.separator())
        for c in COASTS { coast.addItem(item("\(c.name) · \(c.place)", #selector(pickCoast(_:)), c.id, Settings.coast == c.id)) }
        coast.addItem(.separator())
        let hawaii = NSMenu()
        for c in HAWAII { hawaii.addItem(item("\(c.name) · \(c.place)", #selector(pickCoast(_:)), c.id, Settings.coast == c.id)) }
        let hawaiiItem = coast.addItem(withTitle: "Hawaiian beaches", action: nil, keyEquivalent: "")
        hawaiiItem.submenu = hawaii
        if HAWAII.contains(where: { $0.id == Settings.coast }) { hawaiiItem.state = .mixed }
        menu.addItem(submenu("Coast", coast))

        let place = NSMenu()
        place.addItem(item("New place every day", #selector(pickDaily(_:)), nil, Settings.seed == "daily"))
        place.addItem(item("Keep today's place", #selector(keepPlace(_:)), nil, Settings.seed != "daily"))
        place.addItem(.separator())
        place.addItem(item("Shuffle to a new place", #selector(shuffle(_:)), nil, false))
        menu.addItem(submenu("Place", place))

        let weather = NSMenu()
        for w in WEATHERS { weather.addItem(item(w.name, #selector(pickWeather(_:)), w.id, Settings.weather == w.id)) }
        menu.addItem(submenu("Weather", weather))

        let pixels = NSMenu()
        for p in PIXEL_SIZES { pixels.addItem(item(p.name, #selector(pickScale(_:)), p.scale, Settings.scale == p.scale)) }
        menu.addItem(submenu("Pixel size", pixels))

        let rates = NSMenu()
        for r in FRAME_RATES { rates.addItem(item("\(r) frames per second", #selector(pickFPS(_:)), r, Settings.fps == r)) }
        menu.addItem(submenu("Frame rate", rates))

        let battery = NSMenu()
        for b in BATTERY_MODES { battery.addItem(item(b.name, #selector(pickBattery(_:)), b.id, Settings.battery == b.id)) }
        menu.addItem(submenu("On battery", battery))

        menu.addItem(.separator())
        menu.addItem(item("Show time and weather", #selector(toggleHUD(_:)), nil, Settings.hud))
        menu.addItem(item("Play a day in 2 minutes", #selector(toggleFastForward(_:)), nil, Settings.fastForward))
        menu.addItem(item("Play a day's highlights", #selector(toggleReel(_:)), nil, Settings.reel))
        menu.addItem(item(userPaused ? "Resume" : "Pause", #selector(togglePause(_:)), nil, false))
        menu.addItem(.separator())
        menu.addItem(item("Open at Login", #selector(toggleLogin(_:)), nil, SMAppService.mainApp.status == .enabled))
        menu.addItem(.separator())
        menu.addItem(item("About Pixel Shores", #selector(showAbout(_:)), nil, false))
        menu.addItem(NSMenuItem(title: "Quit Pixel Shores", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
    }

    private func item(_ title: String, _ action: Selector, _ value: Any?, _ on: Bool) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: "")
        i.target = self
        i.representedObject = value
        i.state = on ? .on : .off
        return i
    }
    private func submenu(_ title: String, _ sub: NSMenu) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        i.submenu = sub
        return i
    }

    private static var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
    }

    private static func todaySeed() -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: Date())
        let year: Int = c.year ?? 2026
        let month: Int = c.month ?? 1
        let day: Int = c.day ?? 1
        return String(year * 10000 + month * 100 + day)
    }

    @objc private func pickCoast(_ s: NSMenuItem) { Settings.coast = s.representedObject as? String ?? "auto"; applySettings() }
    @objc private func pickDaily(_ s: NSMenuItem) { Settings.seed = "daily"; applySettings() }
    @objc private func keepPlace(_ s: NSMenuItem) { if Settings.seed == "daily" { Settings.seed = Self.todaySeed() }; applySettings() }
    @objc private func shuffle(_ s: NSMenuItem) { Settings.seed = String(Int.random(in: 1...999_999)); applySettings() }
    @objc private func pickWeather(_ s: NSMenuItem) { Settings.weather = s.representedObject as? String ?? "auto"; applySettings() }
    @objc private func pickScale(_ s: NSMenuItem) { Settings.scale = s.representedObject as? Int ?? 4; applySettings() }
    @objc private func pickFPS(_ s: NSMenuItem) { Settings.fps = s.representedObject as? Int ?? 10; applySettings() }
    @objc private func pickBattery(_ s: NSMenuItem) { Settings.battery = s.representedObject as? String ?? "full"; updatePause() }
    @objc private func toggleHUD(_ s: NSMenuItem) { Settings.hud.toggle(); applySettings() }
    @objc private func toggleFastForward(_ s: NSMenuItem) { Settings.fastForward.toggle(); if Settings.fastForward { Settings.reel = false }; applySettings() }
    @objc private func toggleReel(_ s: NSMenuItem) { Settings.reel.toggle(); if Settings.reel { Settings.fastForward = false }; applySettings() }
    @objc private func togglePause(_ s: NSMenuItem) { userPaused.toggle(); updatePause() }
    @objc private func showAbout(_ s: NSMenuItem) {
        // a menu bar app isn't active, so bring it forward or the panel opens behind other windows
        NSApp.activate(ignoringOtherApps: true)
        NSApp.orderFrontStandardAboutPanel(options: [
            .credits: NSAttributedString(string: "Living pixel-art coastlines for your desktop.\ngithub.com/notenti/pixel-shores"),
        ])
    }
    @objc private func toggleLogin(_ s: NSMenuItem) {
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
            else { try SMAppService.mainApp.register() }
        } catch {
            let alert = NSAlert()
            alert.messageText = "Couldn't change Open at Login"
            alert.informativeText = "\(error.localizedDescription)\n\nYou can add Pixel Shores in System Settings › General › Login Items."
            alert.runModal()
        }
    }
}

@main
struct PixelShoresApp {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.accessory)
        app.run()
    }
}
