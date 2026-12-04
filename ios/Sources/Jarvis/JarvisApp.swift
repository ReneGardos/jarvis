import SwiftUI

/// Jarvis som rigtig iOS-app: hele Jarvis (web-appen) i en WKWebView + det en web-app ikke må på iPhone:
/// talegenkendelse på enheden, dansk oplæsning, Siri-genveje, lokale påmindelser og en widget.
@main
struct JarvisApp: App {
    @StateObject private var model = AppModel.shared

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(model)
                .onOpenURL { url in model.handle(url: url) }
        }
    }
}

/// Beskeder til web-appen (fra Siri, widget eller jarvis://-links). Leveres når siden er klar.
enum InboxMessage: Equatable {
    case ask(String)        // send som chatbesked
    case command(String)    // lynkommando (fx "ny opgave …")
    case open(String)       // åbn en side i appen (fx "voice", "meeting")
    case reply(String)      // åbn svar-assistenten med en besked (fra Del-menuen)

    var json: String {
        let (type, text): (String, String) = {
            switch self {
            case .ask(let t): return ("ask", t)
            case .command(let t): return ("command", t)
            case .open(let t): return ("open", t)
            case .reply(let t): return ("reply", t)
            }
        }()
        let obj: [String: String] = ["type": type, "text": text]
        let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{}".utf8)
        return String(decoding: data, as: UTF8.self)
    }
}

@MainActor
final class AppModel: ObservableObject {
    static let shared = AppModel()
    static let appURL = URL(string: "https://renegardos.github.io/jarvis/")!

    @Published var inbox: [InboxMessage] = []

    func enqueue(_ m: InboxMessage) { inbox.append(m) }

    /// jarvis://ask?q=…  ·  jarvis://cmd?q=…  ·  jarvis://reply?q=…  ·  jarvis://open/voice
    func handle(url: URL) {
        guard url.scheme == "jarvis" else { return }
        let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "q" })?.value ?? ""
        switch url.host {
        case "ask" where !q.isEmpty: enqueue(.ask(q))
        case "cmd" where !q.isEmpty: enqueue(.command(q))
        case "reply": enqueue(.reply(q))
        case "open":
            let page = url.pathComponents.dropFirst().first ?? "home"
            enqueue(.open(page))
        default: break
        }
    }
}

struct ContentView: View {
    @EnvironmentObject var model: AppModel
    @State private var failed = false

    var body: some View {
        ZStack {
            Color(red: 0.04, green: 0.05, blue: 0.07).ignoresSafeArea()
            JarvisWebView(url: AppModel.appURL, failed: $failed)
                .ignoresSafeArea(.container, edges: .bottom)
            if failed {
                VStack(spacing: 12) {
                    Text("Jarvis kunne ikke indlæses").font(.headline)
                    Text("Tjek internetforbindelsen. Når Jarvis har været åbnet én gang, virker det meste også offline.")
                        .font(.subheadline).multilineTextAlignment(.center).foregroundStyle(.secondary)
                    Button("Prøv igen") { failed = false; NotificationCenter.default.post(name: .jarvisReload, object: nil) }
                        .buttonStyle(.borderedProminent)
                }
                .padding(24)
                .foregroundStyle(.white)
            }
        }
        .preferredColorScheme(.dark)
    }
}

extension Notification.Name {
    static let jarvisReload = Notification.Name("jarvisReload")
}
