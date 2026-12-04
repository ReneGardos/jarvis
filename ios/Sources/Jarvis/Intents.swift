import AppIntents

/// Siri og Genveje: "Hey Siri, spørg Jarvis" · "Hey Siri, ny opgave i Jarvis" · "Hey Siri, tal med Jarvis".
struct AskJarvisIntent: AppIntent {
    static let title: LocalizedStringResource = "Spørg Jarvis"
    static let description = IntentDescription("Stil Jarvis et spørgsmål. Appen åbner med svaret.")
    static let openAppWhenRun = true

    @Parameter(title: "Spørgsmål", requestValueDialog: "Hvad vil du spørge Jarvis om?")
    var question: String

    @MainActor
    func perform() async throws -> some IntentResult {
        AppModel.shared.enqueue(.ask(question))
        return .result()
    }
}

struct AddTaskIntent: AppIntent {
    static let title: LocalizedStringResource = "Ny opgave i Jarvis"
    static let description = IntentDescription("Opret en opgave. Skriv fx \"ring til revisor i morgen kl. 9\".")
    static let openAppWhenRun = true

    @Parameter(title: "Opgave", requestValueDialog: "Hvad skal opgaven være?")
    var task: String

    @MainActor
    func perform() async throws -> some IntentResult {
        AppModel.shared.enqueue(.command("ny opgave \(task)"))
        return .result()
    }
}

struct ReplyWithJarvisIntent: AppIntent {
    static let title: LocalizedStringResource = "Svar med Jarvis"
    static let description = IntentDescription("Få tre svarforslag til en besked i din egen stil.")
    static let openAppWhenRun = true

    @Parameter(title: "Besked", requestValueDialog: "Hvilken besked skal du svare på?")
    var message: String

    @MainActor
    func perform() async throws -> some IntentResult {
        AppModel.shared.enqueue(.reply(message))
        return .result()
    }
}

struct TalkToJarvisIntent: AppIntent {
    static let title: LocalizedStringResource = "Tal med Jarvis"
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        AppModel.shared.enqueue(.open("voice"))
        return .result()
    }
}

struct JarvisShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AskJarvisIntent(), phrases: ["Spørg \(.applicationName)", "Ask \(.applicationName)"],
                    shortTitle: "Spørg Jarvis", systemImageName: "bubble.left.and.text.bubble.right")
        AppShortcut(intent: AddTaskIntent(), phrases: ["Ny opgave i \(.applicationName)", "Opret opgave i \(.applicationName)"],
                    shortTitle: "Ny opgave", systemImageName: "checklist")
        AppShortcut(intent: ReplyWithJarvisIntent(), phrases: ["Svar med \(.applicationName)", "Reply with \(.applicationName)"],
                    shortTitle: "Svar med Jarvis", systemImageName: "arrowshape.turn.up.left")
        AppShortcut(intent: TalkToJarvisIntent(), phrases: ["Tal med \(.applicationName)", "Talk to \(.applicationName)"],
                    shortTitle: "Tal med Jarvis", systemImageName: "waveform")
    }
}
