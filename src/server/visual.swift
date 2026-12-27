import Foundation
import Vision
import NaturalLanguage

let embedding = NLEmbedding.wordEmbedding(for: .english)
let directory = URL(fileURLWithPath: CommandLine.arguments[1])
for url in try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) where url.pathExtension == "jpg" {
    autoreleasepool {
        let objects = VNClassifyImageRequest()
        let words = VNRecognizeTextRequest()
        words.recognitionLevel = .fast
        let handler = VNImageRequestHandler(url: url, options: [:])
        guard (try? handler.perform([objects, words])) != nil else { return }
        let labels = (objects.results ?? []).prefix(8).filter { $0.confidence >= 0.35 }.map { $0.identifier }
        let text = (words.results ?? []).compactMap { $0.topCandidates(1).first }.filter { $0.confidence >= 0.8 }.prefix(12).map { $0.string }
        var related = [String]()
        for label in labels {
            let near = embedding?.neighbors(for: label, maximumCount: 3) ?? []
            related += near.filter { $0.1 < 0.38 }.map { $0.0 }
        }
        let result = ["file": url.lastPathComponent, "labels": labels.joined(separator: " "), "text": text.joined(separator: " "), "related": related.joined(separator: " ")]
        if let data = try? JSONEncoder().encode(result) { print(String(decoding: data, as: UTF8.self)) }
    }
}
