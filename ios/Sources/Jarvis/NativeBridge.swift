import Foundation
import UIKit
import WebKit
import Speech
import AVFoundation
import UserNotifications

/// Broen mellem web-appen og iOS. Web-appen kalder `jarvisNative.call(cmd, args)` og får et Promise tilbage.
///
/// Kommandoer:
///   info                    → { platform, onDeviceSpeech, version }
///   listen  { lang }        → tekst (talegenkendelse på enheden; stopper selv ved pause, maks. 30 s)
///   stopListening           → true
///   speak   { text, lang }  → true når oplæsningen er færdig
///   stopSpeaking            → true
///   reminders { tasks:[{id,title,due}] } → antal planlagte påmindelser (lokale notifikationer)
@MainActor
final class NativeBridge: NSObject, AVSpeechSynthesizerDelegate {
    static let handlerName = "jarvisNative"

    /// Indsættes før web-appen starter. Giver et Promise-baseret API og markerer at appen kører natively.
    static let bootstrapJS = """
    (function () {
      if (window.jarvisNative) return;
      var cbs = {}, n = 0;
      window.jarvisNative = {
        platform: "ios",
        call: function (cmd, args) {
          return new Promise(function (resolve, reject) {
            var id = ++n; cbs[id] = { resolve: resolve, reject: reject };
            window.webkit.messageHandlers.jarvisNative.postMessage({ id: id, cmd: cmd, args: args || {} });
          });
        },
        _done: function (id, ok, value) {
          var c = cbs[id]; if (!c) return; delete cbs[id];
          ok ? c.resolve(value) : c.reject(new Error(value));
        }
      };
    })();
    """

    private weak var webView: WKWebView?
    private let synth = AVSpeechSynthesizer()
    private var speakDone: [ObjectIdentifier: Int] = [:]
    private var audio: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var listenId: Int?
    private var silenceTimer: Timer?
    private var maxTimer: Timer?
    private var latest = ""

    init(webView: WKWebView) {
        self.webView = webView
        super.init()
        synth.delegate = self
    }

    func handle(_ body: [String: Any]) {
        guard let id = body["id"] as? Int, let cmd = body["cmd"] as? String else { return }
        let args = body["args"] as? [String: Any] ?? [:]
        switch cmd {
        case "info":
            let rec = SFSpeechRecognizer(locale: Locale(identifier: "da-DK"))
            reply(id, true, ["platform": "ios", "onDeviceSpeech": rec?.supportsOnDeviceRecognition ?? false, "version": 1])
        case "listen":
            listen(id: id, lang: args["lang"] as? String ?? "da")
        case "stopListening":
            finishListening(); reply(id, true, true)
        case "speak":
            speak(id: id, text: args["text"] as? String ?? "", lang: args["lang"] as? String ?? "da")
        case "stopSpeaking":
            synth.stopSpeaking(at: .immediate); reply(id, true, true)
        case "haptic":
            DispatchQueue.main.async {
                let style: UIImpactFeedbackGenerator.FeedbackStyle = (args["style"] as? String) == "light" ? .light : .medium
                UIImpactFeedbackGenerator(style: style).impactOccurred()
            }
            reply(id, true, true)
        case "reminders":
            scheduleReminders(id: id, tasks: args["tasks"] as? [[String: Any]] ?? [])
        default:
            reply(id, false, "Ukendt kommando: \(cmd)")
        }
    }

    private func reply(_ id: Int, _ ok: Bool, _ value: Any) {
        let payload: Any = ok ? value : String(describing: value)
        let data = (try? JSONSerialization.data(withJSONObject: ["v": payload])) ?? Data("{\"v\":null}".utf8)
        let json = String(decoding: data, as: UTF8.self)
        webView?.evaluateJavaScript("window.jarvisNative && window.jarvisNative._done(\(id), \(ok), (\(json)).v)")
    }

    // MARK: Talegenkendelse på enheden
    private func listen(id: Int, lang: String) {
        if listenId != nil { finishListening() }
        SFSpeechRecognizer.requestAuthorization { status in
            Task { @MainActor in
                guard status == .authorized else { return self.reply(id, false, "Talegenkendelse er ikke tilladt i Indstillinger.") }
                let locale = Locale(identifier: lang == "en" ? "en-US" : "da-DK")
                guard let rec = SFSpeechRecognizer(locale: locale), rec.isAvailable else {
                    return self.reply(id, false, "Talegenkendelse er ikke tilgængelig lige nu.")
                }
                do {
                    let session = AVAudioSession.sharedInstance()
                    try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker, .allowBluetooth])
                    try session.setActive(true, options: .notifyOthersOnDeactivation)
                    let engine = AVAudioEngine()
                    let req = SFSpeechAudioBufferRecognitionRequest()
                    req.shouldReportPartialResults = true
                    if rec.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }   // lyden forlader ikke enheden
                    let input = engine.inputNode
                    input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { buf, _ in req.append(buf) }
                    engine.prepare(); try engine.start()
                    self.audio = engine; self.request = req; self.listenId = id; self.latest = ""
                    self.task = rec.recognitionTask(with: req) { result, error in
                        Task { @MainActor in
                            if let r = result {
                                self.latest = r.bestTranscription.formattedString
                                self.armSilence()
                                if r.isFinal { self.finishListening() }
                            } else if error != nil {
                                self.finishListening()
                            }
                        }
                    }
                    self.maxTimer = Timer.scheduledTimer(withTimeInterval: 30, repeats: false) { _ in Task { @MainActor in self.finishListening() } }
                    self.armSilence(initial: true)
                } catch {
                    self.reply(id, false, "Mikrofonen kunne ikke startes: \(error.localizedDescription)")
                }
            }
        }
    }

    /// Stop 1,4 s efter sidste ord (6 s hvis der slet ikke er sagt noget endnu).
    private func armSilence(initial: Bool = false) {
        silenceTimer?.invalidate()
        silenceTimer = Timer.scheduledTimer(withTimeInterval: initial ? 6 : 1.4, repeats: false) { _ in
            Task { @MainActor in self.finishListening() }
        }
    }

    private func finishListening() {
        guard let id = listenId else { return }
        listenId = nil
        silenceTimer?.invalidate(); maxTimer?.invalidate()
        audio?.inputNode.removeTap(onBus: 0); audio?.stop()
        request?.endAudio(); task?.cancel()
        audio = nil; request = nil; task = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        reply(id, true, latest.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    // MARK: Oplæsning
    private func speak(id: Int, text: String, lang: String) {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return reply(id, true, true) }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        let u = AVSpeechUtterance(string: String(clean.prefix(4000)))
        let code = lang == "en" ? "en-GB" : "da-DK"
        // Bedste tilgængelige stemme (premium/forbedret hvis den er hentet i Indstillinger → Tilgængelighed)
        u.voice = AVSpeechSynthesisVoice.speechVoices()
            .filter { $0.language == code }
            .max(by: { $0.quality.rawValue < $1.quality.rawValue }) ?? AVSpeechSynthesisVoice(language: code)
        u.rate = AVSpeechUtteranceDefaultSpeechRate
        speakDone[ObjectIdentifier(u)] = id
        synth.speak(u)
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        let key = ObjectIdentifier(u)
        Task { @MainActor in if let id = self.speakDone.removeValue(forKey: key) { self.reply(id, true, true) } }
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) {
        let key = ObjectIdentifier(u)
        Task { @MainActor in if let id = self.speakDone.removeValue(forKey: key) { self.reply(id, true, false) } }
    }

    // MARK: Påmindelser (lokale notifikationer – virker uden server og uden internet)
    private func scheduleReminders(id: Int, tasks: [[String: Any]]) {
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            Task { @MainActor in
                guard granted else { return self.reply(id, false, "Notifikationer er slået fra for Jarvis i Indstillinger.") }
                let iso = ISO8601DateFormatter()
                iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
                let isoPlain = ISO8601DateFormatter()
                let now = Date()
                var reqs: [UNNotificationRequest] = []
                for t in tasks {
                    guard let tid = t["id"] as? String, let dueS = t["due"] as? String,
                          let due = iso.date(from: dueS) ?? isoPlain.date(from: dueS), due > now else { continue }
                    let c = UNMutableNotificationContent()
                    c.title = "Påmindelse"
                    c.body = (t["title"] as? String ?? "Opgave").prefix(200).description
                    c.sound = .default
                    c.userInfo = ["url": "jarvis://open/tasks"]
                    let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: due)
                    reqs.append(UNNotificationRequest(identifier: "task-\(tid)",
                                                      content: c, trigger: UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)))
                }
                reqs = Array(reqs.sorted { ($0.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate() ?? .distantFuture
                    < ($1.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate() ?? .distantFuture }.prefix(60))   // iOS-grænse: 64
                let planned = reqs
                center.getPendingNotificationRequests { pending in
                    let old = pending.map(\.identifier).filter { $0.hasPrefix("task-") }
                    center.removePendingNotificationRequests(withIdentifiers: old)
                    for r in planned { center.add(r) }
                    Task { @MainActor in self.reply(id, true, planned.count) }
                }
            }
        }
    }
}
