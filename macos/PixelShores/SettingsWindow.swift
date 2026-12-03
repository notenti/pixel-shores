// The Settings window (the set-once options, kept out of the menu bar menu) and the first-launch welcome.

import Cocoa

@MainActor
final class SettingsWindowController: NSWindowController {
    private let changed: () -> Void
    private let pixels = NSPopUpButton()
    private let smoothness = NSPopUpButton()
    private let battery = NSPopUpButton()
    private let login = NSButton(checkboxWithTitle: "Open Pixel Shores at login", target: nil, action: nil)

    /// `changed` is called after a setting that the wallpaper needs to hear about changes.
    init(changed: @escaping () -> Void) {
        self.changed = changed
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 420, height: 200),
                              styleMask: [.titled, .closable], backing: .buffered, defer: true)
        window.title = "Pixel Shores Settings"
        window.isReleasedWhenClosed = false
        super.init(window: window)

        pixels.addItems(withTitles: PIXEL_SIZES.map(\.name))
        smoothness.addItems(withTitles: FRAME_RATES.map { "\($0.name) (\($0.fps) frames a second)" })
        battery.addItems(withTitles: BATTERY_MODES.map { $0.id == "slow" ? "\($0.name) (4 frames a second)" : $0.name })
        for (control, action) in [(pixels, #selector(pickPixels)), (smoothness, #selector(pickSmoothness)), (battery, #selector(pickBattery))] {
            control.target = self; control.action = action
        }
        login.target = self; login.action = #selector(toggleLogin)

        let note = NSTextField(wrappingLabelWithString: "Pixel Shores also slows down by itself in Low Power Mode and when your Mac is hot, and pauses when nobody can see the desktop.")
        note.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
        note.textColor = .secondaryLabelColor
        note.preferredMaxLayoutWidth = 280

        func right(_ s: String) -> NSTextField { let l = NSTextField(labelWithString: s); l.alignment = .right; return l }
        let grid = NSGridView(views: [
            [right("Pixel size:"), pixels],
            [right("Smoothness:"), smoothness],
            [right("On battery:"), battery],
            [NSGridCell.emptyContentView, note],
            [NSGridCell.emptyContentView, login],
        ])
        grid.column(at: 0).xPlacement = .trailing
        grid.rowAlignment = .firstBaseline
        grid.rowSpacing = 10
        grid.columnSpacing = 8
        grid.row(at: 4).topPadding = 6
        grid.translatesAutoresizingMaskIntoConstraints = false

        let content = NSView()
        content.addSubview(grid)
        NSLayoutConstraint.activate([
            grid.topAnchor.constraint(equalTo: content.topAnchor, constant: 20),
            grid.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -20),
            grid.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 24),
            grid.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -24),
        ])
        window.contentView = content
        window.center()
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func showWindow(_ sender: Any?) {
        // read the settings fresh each time: Open at Login can also change in System Settings
        pixels.selectItem(at: PIXEL_SIZES.firstIndex { $0.scale == Settings.scale } ?? 1)
        smoothness.selectItem(at: FRAME_RATES.firstIndex { $0.fps == Settings.fps } ?? 2)
        battery.selectItem(at: BATTERY_MODES.firstIndex { $0.id == Settings.battery } ?? 0)
        login.state = LoginItem.isOn ? .on : .off
        super.showWindow(sender)
    }

    @objc private func pickPixels() { Settings.scale = PIXEL_SIZES[pixels.indexOfSelectedItem].scale; changed() }
    @objc private func pickSmoothness() { Settings.fps = FRAME_RATES[smoothness.indexOfSelectedItem].fps; changed() }
    @objc private func pickBattery() { Settings.battery = BATTERY_MODES[battery.indexOfSelectedItem].id; changed() }
    @objc private func toggleLogin() {
        LoginItem.set(login.state == .on)
        login.state = LoginItem.isOn ? .on : .off
    }
}

/// Shown from the menu bar icon once the first shore is on the desktop, until it has been seen.
@MainActor
final class WelcomeViewController: NSViewController {
    private let place: String?
    private let close: () -> Void
    private let login = NSSwitch()

    /// `place` is what's on the desktop now, "Riviera Cove · Ligurian coast".
    init(place: String?, close: @escaping () -> Void) {
        self.place = place
        self.close = close
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func loadView() {
        let width: CGFloat = 280
        let title = NSTextField(labelWithString: "Your shore is on the desktop")
        title.font = .systemFont(ofSize: NSFont.systemFontSize + 2, weight: .semibold)
        var views: [NSView] = [title]
        let today = place.map { NSTextField(labelWithString: "Today: " + $0) }
        if let today {
            today.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
            today.textColor = .secondaryLabelColor
            today.lineBreakMode = .byTruncatingTail
            views.append(today)
        }
        let body = NSTextField(wrappingLabelWithString: "Pixel Shores lives here in the menu bar. Click the waves to pick a coast, change the weather or watch a whole day go by. A new place arrives every morning.")
        body.preferredMaxLayoutWidth = width
        views.append(body)

        // Open at Login, off until you turn it on
        login.state = LoginItem.isOn ? .on : .off
        login.target = self; login.action = #selector(toggleLogin)
        login.controlSize = .small
        let loginLabel = NSTextField(labelWithString: "Open at Login")
        let spacer = NSView()
        spacer.setContentHuggingPriority(.init(1), for: .horizontal)
        let loginRow = NSStackView(views: [loginLabel, spacer, login])
        loginRow.alignment = .centerY
        views.append(loginRow)

        let done = NSButton(title: "Got It", target: self, action: #selector(gotIt))
        done.keyEquivalent = "\r"
        done.bezelColor = .controlAccentColor
        views.append(done)

        let stack = NSStackView(views: views)
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 4
        if let today {
            stack.setCustomSpacing(10, after: today)
            today.widthAnchor.constraint(lessThanOrEqualToConstant: width).isActive = true
        }
        stack.setCustomSpacing(14, after: body)
        stack.setCustomSpacing(16, after: loginRow)
        stack.edgeInsets = NSEdgeInsets(top: 16, left: 16, bottom: 16, right: 16)
        // the popover takes its size from this view, so say how wide it is; every row spans it
        stack.widthAnchor.constraint(equalToConstant: width + 32).isActive = true
        for row in [body, loginRow, done] {
            row.leadingAnchor.constraint(equalTo: stack.leadingAnchor, constant: 16).isActive = true
            row.trailingAnchor.constraint(equalTo: stack.trailingAnchor, constant: -16).isActive = true
        }
        view = stack
    }

    @objc private func toggleLogin() {
        LoginItem.set(login.state == .on)
        login.state = LoginItem.isOn ? .on : .off
    }
    @objc private func gotIt() { close() }
}
