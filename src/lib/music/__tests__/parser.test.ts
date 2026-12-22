import { describe, it, expect } from "vitest";
import {
  parseCifraClubHtml,
  parseRawCifraText,
  parseToneString,
  parseCapoString,
} from "../parser";
import { serializeContentBlocksToRawText } from "../serialize";

describe("Cifra Club HTML deterministic parser", () => {
  it("parses tone with capo shape notation and capo fret number", () => {
    expect(parseToneString("F#m (com forma de Em)")).toEqual({
      key: "Em",
      soundingKey: "F#m",
    });
    expect(parseToneString("Em")).toEqual({
      key: "Em",
      soundingKey: null,
    });
    expect(parseCapoString("2ª casa")).toBe(2);
    expect(parseCapoString("Sem capotraste")).toBe(0);
  });

  it("extracts metadata, capo, sections, chords_only, and lyric_line from modern Cifra Club SSR HTML", () => {
    const sampleHtml = `
      <!doctype html>
      <html>
        <head>
          <meta property="og:title" content="Wonderwall - Oasis - Cifra Club" />
          <script type="application/ld+json">
            {"@context":"https://schema.org","@type":["MusicRecording","Article"],"name":"Oasis - Wonderwall","byArtist":{"@type":"MusicGroup","name":"Oasis"}}
          </script>
          <script type="application/ld+json">
            {"@context":"https://schema.org","@type":"MusicComposition","name":"Wonderwall"}
          </script>
          <script type="application/ld+json">
            {"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Início","item":"https://www.cifraclub.com.br/"},{"@type":"ListItem","position":2,"name":"Rock","item":"https://www.cifraclub.com.br/estilos/rock/"}]}
          </script>
        </head>
        <body>
          <h1>Wonderwall<span class="u-srOnly"> (Cifra verificada)</span></h1>
          <div data-chord-config="true">
            <div><span>Tom<!-- -->: </span> <button data-anchor="--chord-tone">F#m<!-- --> (com forma de Em)</button></div>
            <div><span>Capotraste<!-- -->:</span> <button data-anchor="--chord-capo">2ª casa</button></div>
          </div>
          <pre class="_crVx">
<div class="kvMV">\u200b[Intro] <b data-chord-name="Em7">Em7</b>  <b data-chord-name="G">G</b>  <b data-chord-name="D4">D4</b>  <b data-chord-name="A7(4)">A7(4)</b>
</div><div class="kvMV"><div class="tabs"><span class="tab">[Tab - Intro]
E|---0---3---|
B|---3---3---|
</span></div></div><div class="kvMV">\u200b[Primeira Parte]
</div><div class="kvMV">\u200b  <b data-chord-name="Em7">Em7</b>            <b data-chord-name="G">G</b>
\u200bToday is gonna be the day
</div><div class="kvMV">\u200b         <b data-chord-name="D11/F#">D11/F#</b>              <b data-chord-name="A7(4)">A7(4)</b>
\u200bThat they're gonna throw it back to you
</div>
          </pre>
        </body>
      </html>
    `;

    const result = parseCifraClubHtml(
      sampleHtml,
      "https://www.cifraclub.com.br/oasis/wonderwall/"
    );

    expect(result.title).toBe("Wonderwall");
    expect(result.artist).toBe("Oasis");
    expect(result.genre).toBe("Rock");
    expect(result.original_key).toBe("Em");
    expect(result.capo).toBe(2);
    expect(result.warnings?.length).toBe(1);

    expect(result.content_blocks).toEqual([
      { type: "section", label: "Intro" },
      { type: "chords_only", chords: ["Em7", "G", "D4", "A7(4)"] },
      { type: "section", label: "Primeira Parte" },
      {
        type: "lyric_line",
        chords: [
          { chord: "Em7", charIndex: 2 },
          { chord: "G", charIndex: 17 },
        ],
        lyric: "Today is gonna be the day",
      },
      {
        type: "lyric_line",
        chords: [
          { chord: "D11/F#", charIndex: 9 },
          { chord: "A7(4)", charIndex: 29 },
        ],
        lyric: "That they're gonna throw it back to you",
      },
    ]);
  });
});

describe("Raw text fallback parser", () => {
  it("converts alternating chord/lyric lines, sections, and metadata headers into content_blocks", () => {
    const raw = `
Tom: D
Gênero: Pagode
Capotraste: 0

[Intro] D  G7M  A7  A#°

[Primeira Parte]
D       G7M                  A7
  Assim     que o dia amanheceu
       A#°         Bm    Bm7M
Lá no mar alto da paixão

Refrão:
Gm7         C7(4/9)     F#m7
    Cadê você, que solidão
`;

    const parsed = parseRawCifraText(raw);
    expect(parsed.detectedKey).toBe("D");
    expect(parsed.detectedGenre).toBe("Pagode");
    expect(parsed.detectedCapo).toBe(0);
    expect(parsed.blocks).toEqual([
      { type: "section", label: "Intro" },
      { type: "chords_only", chords: ["D", "G7M", "A7", "A#°"] },
      { type: "section", label: "Primeira Parte" },
      {
        type: "lyric_line",
        chords: [
          { chord: "D", charIndex: 0 },
          { chord: "G7M", charIndex: 8 },
          { chord: "A7", charIndex: 29 },
        ],
        lyric: "  Assim     que o dia amanheceu",
      },
      {
        type: "lyric_line",
        chords: [
          { chord: "A#°", charIndex: 7 },
          { chord: "Bm", charIndex: 19 },
          { chord: "Bm7M", charIndex: 25 },
        ],
        lyric: "Lá no mar alto da paixão",
      },
      { type: "section", label: "Refrão" },
      {
        type: "lyric_line",
        chords: [
          { chord: "Gm7", charIndex: 0 },
          { chord: "C7(4/9)", charIndex: 12 },
          { chord: "F#m7", charIndex: 24 },
        ],
        lyric: "    Cadê você, que solidão",
      },
    ]);
  });

  it("round-trips ContentBlock[] through serializeContentBlocksToRawText and parseRawCifraText", () => {
    const blocks = [
      { type: "section" as const, label: "Intro" },
      { type: "chords_only" as const, chords: ["Em7", "G", "D4"] },
      { type: "section" as const, label: "Verso" },
      {
        type: "lyric_line" as const,
        chords: [
          { chord: "Em7", charIndex: 0 },
          { chord: "G", charIndex: 15 },
        ],
        lyric: "Today is gonna be the day",
      },
    ];

    const serialized = serializeContentBlocksToRawText(blocks);
    const reparsed = parseRawCifraText(serialized);
    expect(reparsed.blocks).toEqual(blocks);
  });
});
