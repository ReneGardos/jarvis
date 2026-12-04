import WidgetKit
import SwiftUI

/// Hjemmeskærms-widget med genveje ind i Jarvis (tal, ny opgave, møde, overblik).
/// Viser ingen private data – den åbner bare appen det rigtige sted via jarvis://-links.
struct Entry: TimelineEntry { let date: Date }

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry(date: .now)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        completion(Timeline(entries: [Entry(date: .now)], policy: .never))
    }
}

private let accent = Color(red: 0.32, green: 0.76, blue: 0.91)

struct ActionTile: View {
    let title: String, symbol: String, url: String
    var body: some View {
        Link(destination: URL(string: url)!) {
            VStack(spacing: 6) {
                Image(systemName: symbol).font(.system(size: 20, weight: .semibold)).foregroundStyle(accent)
                Text(title).font(.caption2.weight(.medium)).foregroundStyle(.white).lineLimit(1)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(RoundedRectangle(cornerRadius: 12).fill(Color.white.opacity(0.06)))
        }
    }
}

struct JarvisWidgetView: View {
    @Environment(\.widgetFamily) var family
    var body: some View {
        Group {
            if family == .accessoryCircular {
                // Låseskærm: rund knap der starter tale
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "waveform").font(.system(size: 20, weight: .semibold))
                }
                .widgetURL(URL(string: "jarvis://open/voice"))
            } else if family == .accessoryRectangular {
                VStack(alignment: .leading, spacing: 2) {
                    Label("Jarvis", systemImage: "waveform").font(.headline)
                    Text("Tryk for at tale").font(.caption)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .widgetURL(URL(string: "jarvis://open/voice"))
            } else if family == .accessoryInline {
                Label("Tal med Jarvis", systemImage: "waveform")
                    .widgetURL(URL(string: "jarvis://open/voice"))
            } else if family == .systemSmall {
                // Små widgets understøtter ikke Link – hele widgetten åbner via widgetURL
                VStack(alignment: .leading, spacing: 8) {
                    Circle().fill(RadialGradient(colors: [.white, accent, accent.opacity(0.2)], center: .center, startRadius: 1, endRadius: 22))
                        .frame(width: 40, height: 40)
                    Spacer()
                    Text("Tal med Jarvis").font(.headline).foregroundStyle(.white)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .widgetURL(URL(string: "jarvis://open/voice"))
            } else {
                HStack(spacing: 8) {
                    ActionTile(title: "Tal", symbol: "waveform", url: "jarvis://open/voice")
                    ActionTile(title: "Svar", symbol: "arrowshape.turn.up.left", url: "jarvis://reply")
                    ActionTile(title: "Opgaver", symbol: "checklist", url: "jarvis://open/tasks")
                    ActionTile(title: "Møde", symbol: "person.2.wave.2", url: "jarvis://open/meeting")
                }
            }
        }
        .containerBackground(for: .widget) {
            if family == .systemSmall || family == .systemMedium { Color(red: 0.06, green: 0.07, blue: 0.09) } else { Color.clear }
        }
    }
}

@main
struct JarvisWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "JarvisWidget", provider: Provider()) { _ in JarvisWidgetView() }
            .configurationDisplayName("Jarvis")
            .description("Tal med Jarvis, svar på beskeder, se opgaver og start mødenoter med ét tryk.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}
