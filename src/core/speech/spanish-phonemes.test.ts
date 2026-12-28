import { describe, expect, it } from 'vitest';
import { pauseAfter, sentencePauses, PARAGRAPH_MARK } from './pauses';
import { estimateWordTimings, normalizeSpanishText, numberToWords, sentencePhonemes, spanishPhonemes, splitSentences } from './spanish-phonemes';

// Reference phonemes produced by espeak-ng (es-419), the phonemizer Piper voices were trained with.
const SENTENCES: Array<[string, string[]]> = [
  [
    "En mil ochocientos ochenta y tres, un volcán hizo que el cielo se volviera rojo en todo el mundo.",
    [
      "en mˈil ˌotʃosjˈɛntos otʃˈɛnta i tɾˈes, ˈum bolkˈan ˈiso ke el sjˈelo se βolβjˈeɾa rˈoxo en tˈoðo el mˈundo."
    ]
  ],
  [
    "Nadie entendía por qué los atardeceres duraban horas.",
    [
      "nˈaðje ˌentendˈiʲa poɾ kˈe los ˌataɾðesˈeɾes ðuɾˈaβan ˈoɾas."
    ]
  ],
  [
    "La gente pensaba que había incendios en las ciudades vecinas.",
    [
      "la xˈɛnte pensˈaβa ke aβˈiʲa insˈɛndjos en las sjuðˈaðes βesˈinas."
    ]
  ],
  [
    "Los bomberos de Nueva York salieron corriendo hacia el horizonte.",
    [
      "los βombˈeɾos ðe nwˈeβa ʝˈoɾk saljˈeɾon kˌoriʲˈɛndo ˌasja el ˌoɾisˈonte."
    ]
  ],
  [
    "Pero no había fuego. Había ceniza, millones de toneladas, flotando a treinta kilómetros de altura.",
    [
      "pˌeɾo nˈo aβˈiʲa fwˈeɣo.",
      "aβˈiʲa senˈisa, mijjˈones ðe tˌonelˈaðas, flotˈando a tɾˈeɪnta kilˈometɾos ðe altˈuɾa."
    ]
  ],
  [
    "Mira, es como cuando derramas leche en el café y se queda girando.",
    [
      "mˈiɾa, ˈes kˌomo kwˌando ðerˈamas lˈetʃe en el kafˈe i se kˈeða xiɾˈando."
    ]
  ],
  [
    "La ceniza dio la vuelta al planeta en apenas dos semanas.",
    [
      "la senˈisa ðjˈo la βwˈelta al planˈeta en apˈenas ðˈos semˈanas."
    ]
  ],
  [
    "Y aquí viene lo más raro: el famoso cuadro El grito podría haber pintado ese cielo.",
    [
      "iʲ akˈi βjˈene lo mˈas rˈaɾo: el famˈoso kwˈaðɾo el ɣɾˈito poðɾˈiʲa aβˈeɾ pintˈaðo ˈese sjˈelo."
    ]
  ],
  [
    "¿Te imaginas? Un volcán en Indonesia terminó en un museo de Noruega.",
    [
      "te ˌimaxˈinas?",
      "ˈum bolkˈan en ˌindonˈesja tˌeɾminˈo en ˈun musˈeo ðe nˌoɾuˈeɣa."
    ]
  ],
  [
    "Los científicos midieron la explosión con barómetros de todo el mundo.",
    [
      "los sjentˈifikos miðjˈeɾon la ˌeksplosjˈon kom baɾˈometɾos ðe tˈoðo el mˈundo."
    ]
  ],
  [
    "El sonido se escuchó a cuatro mil ochocientos kilómetros de distancia.",
    [
      "el sonˈiðo se ˌeskutʃˈo a kwˈatɾo mˈil ˌotʃosjˈɛntos kilˈometɾos ðe ðistˈansja."
    ]
  ],
  [
    "Hoy sabemos que fue el ruido más fuerte de la historia.",
    [
      "ˈoɪ saβˈemos ke fwˈe el ruˈiðo mˈas fwˈeɾte ðe la istˈoɾja."
    ]
  ],
  [
    "Si te gustó esta historia, guárdala y compártela con alguien curioso.",
    [
      "si te ɣustˈo ˈesta istˈoɾja, ɡwˈaɾðala i kompˈaɾtela kon ˈalɣjen kuɾjˈoso."
    ]
  ],
  [
    "El agua del océano se retiró y luego volvió con olas gigantes.",
    [
      "el ˈaɣwa ðel osˈeano se rˌetiɾˈo i luˈeɣo βolβjˈo kon ˈolas xiɣˈantes."
    ]
  ],
  [
    "Durante semanas, la luna se vio azul y el sol, verde.",
    [
      "duɾˈante semˈanas, la lˈuna se βjˈo asˈul iʲ el sˈol, bˈeɾðe."
    ]
  ],
  [
    "Las aves dejaron de cantar y los perros aullaban sin parar.",
    [
      "las ˈaβes ðexˈaɾon de kantˈaɾ i los pˈeros aʊjjˈaβan sim paɾˈaɾ."
    ]
  ],
  [
    "Un marinero escribió en su diario que pensó que era el fin del mundo.",
    [
      "ˈun mˌaɾinˈeɾo ˌeskɾiβjˈo en su ðjˈaɾjo ke pensˈo ke ˈeɾa el fˈin del mˈundo."
    ]
  ],
  [
    "Nadie le creyó hasta que llegaron los periódicos.",
    [
      "nˈaðje le kɾeʝˈo ˌasta ke ʝeɣˈaɾon los peɾjˈoðikos."
    ]
  ],
  [
    "La erupción cambió el clima durante cinco años.",
    [
      "la ˌeɾupsjˈon kambjˈo el klˈima ðuɾˈante sˈinko ˈaɲos."
    ]
  ],
  [
    "Y todo empezó con una pequeña nube de humo.",
    [
      "i tˈoðo ˌempesˈo kon ˈuna pekˈeɲa nˈuβe ðe ˈumo."
    ]
  ]
];

const WORDS: Record<string, string> = {
  "abajo": "aβˈaxo",
  "cambios": "kˈambjos",
  "copiar": "kopjˈaɾ",
  "elegir": "ˌelexˈiɾ",
  "escribir": "ˌeskɾiβˈiɾ",
  "funciona": "funsjˈona",
  "guía": "ɡˈiʲa",
  "importantes": "ˌimpoɾtˈantes",
  "respuesta": "respwˈesta",
  "seguridad": "sˌeɣuɾiðˈad",
  "solución": "sˌolusjˈon",
  "superponer": "sˌupeɾponˈeɾ",
  "tuyos": "tˈuʝos",
  "amarilla": "ˌamaɾˈijja",
  "biblioteca": "bˌiβliʲotˈeka",
  "aceleración": "ˌaselˌeɾasjˈon",
  "acepta": "asˈepːta",
  "escena": "esˈena",
  "congelar": "kˌoŋxelˈaɾ",
  "automáticamente": "ˌaʊtomˈatikamˈente",
  "cuenta": "kwˈɛnta",
  "dentro": "dˈɛntɾo",
  "audio": "ˈaʊðjo",
  "aunque": "ˈaʊnke"
};

describe('spanish phonemes', () => {
  it('matches espeak on story narration', () => {
    for (const [text, expected] of SENTENCES) {
      expect(spanishPhonemes(text).map((sentence) => sentence.join('')), text).toEqual(expected);
    }
  });

  it('matches espeak on single words (stress, diphthongs, hiatus, soft consonants)', () => {
    for (const [word, expected] of Object.entries(WORDS)) {
      expect(sentencePhonemes(word).join(''), word).toBe(expected);
    }
  });

  it('writes numbers, decimals and symbols as words', () => {
    expect(numberToWords(1883)).toBe('mil ochocientos ochenta y tres');
    expect(numberToWords(21000)).toBe('veintiun mil');
    expect(numberToWords(2_500_000)).toBe('dos millones quinientos mil');
    expect(normalizeSpanishText('Un 50% de 12.5 + 3')).toBe('Un cincuenta por ciento de doce punto cinco más tres');
  });

  it('splits sentences but not decimals, and spells abbreviations', () => {
    expect(splitSentences('Hola. ¿Cómo estás? Mide 12.5 metros!')).toEqual(['Hola.', '¿Cómo estás?', 'Mide 12.5 metros!']);
    expect(sentencePhonemes('MP4').join('')).toBe('ˌemepˈe kwˈatɾo');
  });

  it('estimates when each word is said, with the pause between sentences', () => {
    const words = estimateWordTimings('Hola. El océano produce oxígeno.', 3.28);
    expect(words.map((word) => word.text)).toEqual(['Hola', 'El', 'océano', 'produce', 'oxígeno']);
    expect(words[0].start).toBe(0);
    expect(words[1].start - words[0].end).toBeCloseTo(pauseAfter('.', false, 0), 5);
    expect(words.at(-1)!.end).toBeCloseTo(3.28, 5);
    expect(words[4].end - words[4].start).toBeGreaterThan(words[1].end - words[1].start);
  });
});

describe('Spanish from Spain (distinción, lleísmo)', () => {
  it('says c before e/i and z as θ and ll as ʎ, like espeak-ng "es"', () => {
    expect(spanishPhonemes('El cielo de la calle se volvió rojo.', 'spain').map((s) => s.join(''))).toEqual(['el θjˈelo ðe la kˈaʎe se βolβjˈo rˈoxo.']);
    expect(spanishPhonemes('Zapato, cereza y llave.', 'spain').map((s) => s.join(''))).toEqual(['θapˈato, θeɾˈeθa i ʎˈaβe.']);
    expect(spanishPhonemes('Hacia la ciudad de Valencia, yo me voy.', 'spain').map((s) => s.join(''))).toEqual(['ˌaθja la θjuðˈad ðe βalˈɛnθja, ʝˈo me βˈoɪ.']);
    expect(spanishPhonemes('CBD', 'spain')[0].join('')).toBe('θˌeβˌeðˈe');
  });

  it('keeps seseo by default', () => {
    expect(spanishPhonemes('Zapato, cereza y llave.').map((s) => s.join(''))).toEqual(['sapˈato, seɾˈesa i ʝˈaβe.']);
  });

  it('pauses longer after a question and at the end of a paragraph, a little differently each time', () => {
    const sentences = spanishPhonemes('¿Sabías esto? Es así.\n\nOtro párrafo: aquí. Fin.');
    expect(sentences.map((symbols) => symbols.includes(PARAGRAPH_MARK))).toEqual([false, true, false, false]);
    const pauses = sentencePauses(sentences);
    expect(pauses).toHaveLength(3);
    expect(pauses[0]).toBeGreaterThan(0.34);
    expect(pauses[1]).toBeGreaterThan(0.55);
    expect(pauses[2]).toBeLessThan(0.4);
    expect(new Set([pauseAfter('.', false, 0), pauseAfter('.', false, 1), pauseAfter('.', false, 2)]).size).toBe(3);
  });

  it('times captions with the same pauses the voice makes', () => {
    const text = 'Uno dos. Tres cuatro.\nCinco seis.';
    const words = estimateWordTimings(text, 4);
    const pauses = sentencePauses(spanishPhonemes(text));
    expect(words[2].start - words[1].end).toBeCloseTo(pauses[0], 5);
    expect(words[4].start - words[3].end).toBeCloseTo(pauses[1], 5);
    expect(words.at(-1)!.end).toBeCloseTo(4, 5);
  });
});
