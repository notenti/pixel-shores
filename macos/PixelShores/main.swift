// Pixel Shores — a live pixel-art wallpaper for macOS.
//
// macOS has no public API for third-party live wallpapers, so like every live-wallpaper app this
// places a borderless, click-through window at desktop level (behind the desktop icons) on every
// display and every Space, and runs the live scene (web/live.html) inside it.
// A menu bar item holds the settings. Build with macos/build.sh.

import Cocoa
import WebKit
import ServiceManagement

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
let WEATHERS: [(id: String, name: String)] = [
    ("auto", "Suits the coast"), ("clear", "Clear"), ("clouds", "Afternoon clouds"), ("marine", "Morning fog"),
    ("overcast", "Overcast"), ("showers", "Passing showers"), ("storm", "Afternoon storm"),
]
let PIXEL_SIZES: [(scale: Int, name: String)] = [(6, "Chunky"), (4, "Standard"), (3, "Fine")]
let FRAME_RATES: [Int] = [6, 10, 15]

struct Settings {
    private static let d = UserDefaults.standard
    static var coast: String { get { d.string(forKey: "coast") ?? "auto" } set { d.set(newValue, forKey: "coast") } }
    /// "daily" for a new place every day, otherwise a fixed number
    static var seed: String { get { d.string(forKey: "seed") ?? "daily" } set { d.set(newValue, forKey: "seed") } }
    static var weather: String { get { d.string(forKey: "weather") ?? "auto" } set { d.set(newValue, forKey: "weather") } }
    static var scale: Int { get { d.object(forKey: "scale") as? Int ?? 4 } set { d.set(newValue, forKey: "scale") } }
    static var fps: Int { get { d.object(forKey: "fps") as? Int ?? 10 } set { d.set(newValue, forKey: "fps") } }
    static var hud: Bool { get { d.bool(forKey: "hud") } set { d.set(newValue, forKey: "hud") } }
    static var fastForward: Bool { get { d.bool(forKey: "fastForward") } set { d.set(newValue, forKey: "fastForward") } }
    static var whales: Bool { get { d.object(forKey: "whales") as? Bool ?? true } set { d.set(newValue, forKey: "whales") } }
    static var fireworks: Bool { get { d.object(forKey: "fireworks") as? Bool ?? true } set { d.set(newValue, forKey: "fireworks") } }

    static func effectiveFPS(lowPower: Bool) -> Int { lowPower ? min(fps, 6) : fps }

    static func query(lowPower: Bool) -> String {
        var q = URLComponents()
        q.queryItems = [
            URLQueryItem(name: "coast", value: coast),
            URLQueryItem(name: "seed", value: seed),
            URLQueryItem(name: "weather", value: weather),
            URLQueryItem(name: "scale", value: String(scale)),
            URLQueryItem(name: "fps", value: String(effectiveFPS(lowPower: lowPower))),
            URLQueryItem(name: "hud", value: hud ? "1" : "0"),
            URLQueryItem(name: "speed", value: fastForward ? "720" : "1"),
            URLQueryItem(name: "whales", value: whales ? "1" : "0"),
            URLQueryItem(name: "fireworks", value: fireworks ? "1" : "0"),
        ]
        return q.percentEncodedQuery ?? ""
    }

    /// The settings the running page can change without rebuilding its scene (see pixelShoresSet in live.html).
    static func liveScript(lowPower: Bool) -> String {
        "window.pixelShoresSet && window.pixelShoresSet({hud: \(hud), fps: \(effectiveFPS(lowPower: lowPower)), speed: \(fastForward ? 720 : 1), fireworks: \(fireworks)})"
    }
}

// MARK: - Wallpaper window

@MainActor
final class WallpaperWindow: NSWindow {
    let webView: WKWebView
    let screenID: CGDirectDisplayID

    init(screen: NSScreen) {
        screenID = (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
        let config = WKWebViewConfiguration()
        config.suppressesIncrementalRendering = true
        webView = WKWebView(frame: NSRect(origin: .zero, size: screen.frame.size), configuration: config)
        super.init(contentRect: screen.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        setFrame(screen.frame, display: false)
        // just above the system wallpaper, below the desktop icons
        level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)))
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        ignoresMouseEvents = true
        isOpaque = true
        hasShadow = false
        backgroundColor = .black
        isReleasedWhenClosed = false
        animationBehavior = .none
        webView.autoresizingMask = [.width, .height]
        webView.setValue(false, forKey: "drawsBackground")
        contentView = webView
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    func load(query: String) {
        guard let dir = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true),
              let url = URL(string: dir.appendingPathComponent("live.html").absoluteString + "?" + query) else { return }
        webView.loadFileURL(url, allowingReadAccessTo: dir)
    }

    func run(_ script: String) {
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    func setPaused(_ paused: Bool) {
        webView.evaluateJavaScript("window.pixelShoresPause && window.pixelShoresPause(\(paused))", completionHandler: nil)
    }
}

// MARK: - App

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var windows: [WallpaperWindow] = []
    private var statusItem: NSStatusItem!
    private var userPaused = false
    private var screensAsleep = false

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
    }

    // MARK: windows

    private var lowPower: Bool { ProcessInfo.processInfo.isLowPowerModeEnabled }

    private func rebuildWindows() {
        for w in windows {
            NotificationCenter.default.removeObserver(self, name: NSWindow.didChangeOcclusionStateNotification, object: w)
            w.orderOut(nil)
            w.close()
        }
        windows = NSScreen.screens.map { screen in
            let w = WallpaperWindow(screen: screen)
            NotificationCenter.default.addObserver(self, selector: #selector(occlusionChanged(_:)), name: NSWindow.didChangeOcclusionStateNotification, object: w)
            w.load(query: Settings.query(lowPower: lowPower))
            w.orderBack(nil)
            return w
        }
    }

    private func reload() {
        let q = Settings.query(lowPower: lowPower)
        windows.forEach { $0.load(query: q) }
    }

    /// Send the settings that don't need a new scene to the running pages, without reloading them.
    private func applyLive() {
        let js = Settings.liveScript(lowPower: lowPower)
        windows.forEach { $0.run(js) }
    }

    private func updatePause() {
        for w in windows {
            let hidden = !w.occlusionState.contains(.visible)
            w.setPaused(userPaused || screensAsleep || hidden)
        }
    }

    @objc private func screensChanged() { rebuildWindows() }
    @objc private func powerChanged() { DispatchQueue.main.async { self.applyLive() } }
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

        menu.addItem(.separator())
        menu.addItem(item("Whales", #selector(toggleWhales(_:)), nil, Settings.whales))
        menu.addItem(item("Weekend fireworks", #selector(toggleFireworks(_:)), nil, Settings.fireworks))
        menu.addItem(item("Show time and weather", #selector(toggleHUD(_:)), nil, Settings.hud))
        menu.addItem(item("Play a day in 2 minutes", #selector(toggleFastForward(_:)), nil, Settings.fastForward))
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

    @objc private func pickCoast(_ s: NSMenuItem) { Settings.coast = s.representedObject as? String ?? "auto"; reload() }
    @objc private func pickDaily(_ s: NSMenuItem) { Settings.seed = "daily"; reload() }
    @objc private func keepPlace(_ s: NSMenuItem) { if Settings.seed == "daily" { Settings.seed = Self.todaySeed() }; reload() }
    @objc private func shuffle(_ s: NSMenuItem) { Settings.seed = String(Int.random(in: 1...999_999)); reload() }
    @objc private func pickWeather(_ s: NSMenuItem) { Settings.weather = s.representedObject as? String ?? "auto"; reload() }
    @objc private func pickScale(_ s: NSMenuItem) { Settings.scale = s.representedObject as? Int ?? 4; reload() }
    @objc private func pickFPS(_ s: NSMenuItem) { Settings.fps = s.representedObject as? Int ?? 10; applyLive() }
    @objc private func toggleWhales(_ s: NSMenuItem) { Settings.whales.toggle(); reload() }
    @objc private func toggleFireworks(_ s: NSMenuItem) { Settings.fireworks.toggle(); applyLive() }
    @objc private func toggleHUD(_ s: NSMenuItem) { Settings.hud.toggle(); applyLive() }
    @objc private func toggleFastForward(_ s: NSMenuItem) { Settings.fastForward.toggle(); applyLive() }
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
