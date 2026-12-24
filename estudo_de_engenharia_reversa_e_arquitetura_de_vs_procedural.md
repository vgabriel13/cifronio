# Estudo Técnico: Softwares de Acompanhamento Musical Procedural e Engenharia para Web

## 1. Introdução
O objetivo deste documento é levantar e analisar a arquitetura de softwares de acompanhamento automático (auto-accompaniment) e geradores procedurais de VS (Virtual Backing Tracks). A partir dessa engenharia reversa conceitual, propomos uma estrutura de dados e uma arquitetura de software para construir uma ferramenta web integrada a um site de cifras, operando com **níveis progressivos de assistência musical**.

---

## 2. Levantamento de Softwares e Engines de Referência

Para entender como o mercado resolve a geração procedural de acompanhamento a partir de cifras e BPM, analisamos os principais expoentes:

### 2.1. Band-in-a-Box (PG Music)
*   **Como funciona:** Utiliza uma abordagem híbrida de **MIDI + RealTracks** (stems de áudio reais gravados por músicos em múltiplos tons e andamentos).
*   **Engine:** O motor analisa a progressão de acordes (cifras), o estilo selecionado (StyleMaker) e aplica regras probabilísticas para escolher padrões de frases rítmicas e harmônicas.
*   **Armazenamento:** Arquivos `.SGU` / `.MGU` (metadados da música: BPM, tom, estrutura de acordes) e arquivos `.STY` (definições de estilo, contendo matrizes de padrões rítmicos e regras de condução de vozes).

### 2.2. iReal Pro
*   **Como funciona:** 100% baseado em síntese MIDI (usando *SoundFonts* / `.sf2` no motor nativo).
*   **Engine:** Um interpretador em tempo real que lê uma grade de compassos e acordes. Para cada estilo (Jazz, Bossa, Rock, Pop), existe uma biblioteca de "loops" MIDI neutros (escritos em Dó Maior ou em intervalos relativos) que são transpostos matematicamente em tempo real para o acorde atual.
*   **Armazenamento:** Usa um formato de texto proprietário compactado (frequentemente serializado em URLs `irealb://`), extremamente leve, que guarda apenas a grade de acordes, repetições, estilo e BPM.

### 2.3. Strum GS-2 / EZkeys / Scaler 2 (Plugins VST)
*   **Como funciona:** Motores focados em *voice leading* (condução de vozes) e humanização.
*   **Engine:** Algoritmos que evitam saltos bruscos entre acordes (ex: ao passar de `C` para `F`, o motor escolhe a inversão mais próxima `C-F-A` em vez de `F-A-C`). Também aplicam *micro-timing* (atrasos de milissegundos) e variação de *velocity* (força da nota) para soar humano.

---

## 3. Mecânicas Principais de um Motor Procedural

Para replicar essas capacidades na web, a engine precisa dominar quatro pilares:

1.  **Parser de Cifras (Chord Parser):** Converte strings como `"Cm7(b5)/Bb"` em objetos estruturados contendo: Fundamental (Root), Qualidade (Menor, 7ª, etc.), Extensões/Tensões (b5) e Baixo (Bass/Inversão).
2.  **Voice Leading (Condução de Vozes):** Calcula as notas do acorde atual buscando a menor distância em semitons em relação ao acorde anterior, evitando o efeito "robótico" de acordes sempre no estado fundamental.
3.  **Mapeamento de Padrões (Pattern Mapping):** Em vez de gravar notas fixas, o estilo armazena graus da escala/acorde (ex: `Tônica`, `3ª`, `5ª`, `7ª`, `Nota de Passagem`). O motor substitui esses graus pelas notas reais do acorde do compasso atual.
4.  **Scheduler de Precisão (Lookahead Scheduling):** Como o JavaScript não tem *timing* preciso no *event loop* principal (`setTimeout`), usa-se o *Web Audio API Clock* (`audioContext.currentTime`) combinando um timer curto em JS que agenda notas com alguns milissegundos de antecedência (técnica de *Chris Wilson*).

---

## 4. Proposta de Níveis de Assistência (Product Design)

A grande diferenciação do nosso sistema será a progressão gradual de acompanhamento, ideal para músicos em diferentes estágios de prática ou apresentações ao vivo:

| Nível | Nome | Descrição Funcional | Elementos Ativos |
| :--- | :--- | :--- | :--- |
| **Nível 1** | **Metrônomo Inteligente** | Apenas marcação de tempo customizável, com acentuação de compasso (ex: 4/4, 3/4, 6/8) e *count-in* (contagem inicial). | Click / Shaker / Subdivisões (semínima, colcheia, tercina). |
| **Nível 2** | **Cozinha / Groove (Percussivo)** | Adiciona uma bateria e percussão procedural que acompanha a dinâmica da música (ex: verso mais leve, refrão com prato de condução/crash). | Nível 1 + Bateria (Bumbo, Caixa, Chimbal) e Percussão baseada no Estilo. |
| **Nível 3** | **Fundação Harmônica (Baixo + Pad)** | Introduz a noção de tom e progressão. Um baixo segue a fundamental/inversões e um *Pad/Drone* sustenta as notas-guia do acorde no mesmo tom. | Nível 2 + Contrabaixo procedural + Synth Pad suave. |
| **Nível 4** | **Assistência Semi-Completa (Full VS)** | Acompanhamento completo pronto para tocar junto ou estudar improviso. Adiciona instrumentos harmônicos/rítmicos (violão/piano) com *voice leading*. | Nível 3 + Piano/Teclado (Comping) ou Violão (Dedilhado/Batida) + Viradas (Fills). |

---

## 5. Estrutura de Dados Sugerida (JSON)

Para armazenar as músicas e os estilos de forma leve e compatível com um banco de dados web (NoSQL ou PostgreSQL/JSONB), propomos duas estruturas principais:

### 5.1. Estrutura da Música (`SongSchema`)
Desacopla a cifra da execução, permitindo alterar BPM e Tom dinamicamente.

```json
{
  "id": "song_001",
  "title": "Exemplo Bossa",
  "artist": "Compositor",
  "meta": {
    "bpm": 124,
    "key": "C",
    "timeSignature": [4, 4],
    "styleId": "bossa_nova_classic"
  },
  "sections": [
    {
      "id": "sec_a",
      "label": "Verso A",
      "energy": 0.4,
      "bars": [
        {
          "index": 0,
          "chords": [
            { "symbol": "Cmaj7", "beat": 0, "duration": 4 }
          ]
        },
        {
          "index": 1,
          "chords": [
            { "symbol": "A7(b13)", "beat": 0, "duration": 2 },
            { "symbol": "Dm7", "beat": 2, "duration": 2 }
          ]
        }
      ]
    }
  ]
}
```

### 5.2. Estrutura do Estilo (`StyleSchema`)
Define as "regras" procedurais que a engine vai ler, usando graus harmônicos em vez de notas fixas.

```json
{
  "id": "bossa_nova_classic",
  "name": "Bossa Nova Clássica",
  "swing": 0.0,
  "patterns": {
    "drums": {
      "kick": [0.0, 1.5, 2.0, 3.5],
      "rimshot": [0.0, 1.5, 3.0],
      "hihat": [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5]
    },
    "bass": [
      { "beat": 0.0, "duration": 1.5, "degree": "ROOT", "velocity": 0.9 },
      { "beat": 1.5, "duration": 0.5, "degree": "FIFTH_LOW", "velocity": 0.7 },
      { "beat": 2.0, "duration": 1.5, "degree": "ROOT", "velocity": 0.85 },
      { "beat": 3.5, "duration": 0.5, "degree": "FIFTH_LOW", "velocity": 0.65 }
    ],
    "comping_keys": [
      { "beat": 0.0, "duration": 1.0, "voicing": "SHELL_AND_TENSIONS", "velocity": 0.6 },
      { "beat": 1.5, "duration": 1.0, "voicing": "SHELL_AND_TENSIONS", "velocity": 0.5 },
      { "beat": 3.0, "duration": 1.0, "voicing": "SHELL_AND_TENSIONS", "velocity": 0.55 }
    ]
  }
}
```

---

## 6. Arquitetura de Implementação na Web

Para integrar essa engine diretamente em uma página web de cifras online (ex: React/Next.js, Vue ou Vanilla JS):

### 6.1. Stack Tecnológica Recomendada
*   **Síntese e Agendamento de Áudio:** `Tone.js` (construído sobre Web Audio API). Facilita enormemente o controle de `Transport` (BPM global, loop de compassos, agendamento exato de eventos).
*   **Teoria Musical e Parser de Cifras:** `Tonal.js` (`@tonaljs/tonal`). Biblioteca leve e robusta para fazer *parse* de qualquer cifra, transpor tons, calcular escalas e obter as notas MIDI de um acorde.
*   **Instrumentos / Timbres:**
    *   *Abordagem Leve (Baixo consumo de banda):* **WebAudioFont** ou **Tone.Sampler** carregando amostras curtas em `.mp3`/`.ogg` (multi-sampling apenas a cada 3 ou 4 semitons e fazendo *pitch-shift* no restante).
    *   *Abordagem Sintetizada:* `Tone.Synth` / `Tone.PolySynth` para o Nível 1 (Metrônomo) e Nível 3 (Pad/Drone), exigindo 0 KB de download de áudio.

### 6.2. Fluxo de Execução (Pipeline)
1.  **Leitura da Página de Cifra:** O sistema lê a cifra exibida na tela (ou o JSON estruturado correspondente) e converte em uma *Timeline* de compassos.
2.  **Sincronização Visual (Auto-scroll & Highlight):** O `Tone.Draw.schedule()` sincroniza o áudio com a UI. Enquanto o `Tone.Transport` toca o compasso $N$, a cifra correspondente na tela recebe uma classe CSS de destaque (ex: `.active-chord`).
3.  **Mixer / Seletor de Nível em Tempo Real:** Uma barra flutuante (footer player) permite ao usuário:
    *   Ajustar o **BPM** (ex: 60 a 200) via slider ou *Tap Tempo*.
    *   Alterar o **Tom** (+/- semitons), o que aciona o `Tonal.js` para recalcular as notas em tempo real sem parar a reprodução.
    *   Alternar entre os **Níveis 1 a 4** simplesmente ativando/desativando (mute/unmute com *fade* rápido) os barramentos (*Buses*) de áudio correspondentes no `Tone.js`.

---

## 7. Roteiro de Desenvolvimento (Roadmap Sugerido)

*   **Fase 1 (MVP - Níveis 1 e 2):** Implementar `Tone.Transport`, slider de BPM, metrônomo com subdivisões e um sequenciador básico de bateria (Rock, Pop, Bossa, Samba) usando *samples* curtos.
*   **Fase 2 (Parser e Sincronia - Nível 3):** Integrar `Tonal.js` para ler a grade de cifras da página, adicionar o controle de transposição de tom e sintetizar a linha de baixo e o *Pad* harmônico.
*   **Fase 3 (Voice Leading e Realismo - Nível 4):** Implementar algoritmo de condução de vozes para piano/violão, adicionar humanização (*velocity* aleatório leve e *micro-timing*) e criar padrões de virada (fills) a cada 4 ou 8 compassos.