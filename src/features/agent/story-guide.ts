/**
 * How to write and stage a short animated story (55–70 s) for Reels, TikTok and Shorts.
 * The structure (paradox hook, escalation, "you see" pivot with an analogy, ironic payoff) and the
 * pacing numbers are adapted from mromidev/claude-animated-shorts (MIT License,
 * https://github.com/mromidev/claude-animated-shorts), rewritten for this editor's tools and Spanish.
 */
export const STORY_GUIDE = {
  length: '55–70 seconds; about 3.5 words per second of narration (190–240 words in Spanish).',
  structure: [
    { beat: 'Gancho (0–3 s)', how: 'A paradox or impossible-sounding fact in one sentence, spoken from the first frame. No intro, no logo, no greeting.' },
    { beat: 'Contexto (3–12 s)', how: 'Where and when, in two short sentences. The wide shot of the world.' },
    { beat: 'Escalada (12–35 s)', how: 'Three facts that make it stranger or bigger, each one sentence. A new shot or expression on every fact; re-hook about every 10 s with a question.' },
    { beat: 'Misterio (35–42 s)', how: 'State what nobody understood. Characters worried or thinking; slow push-in.' },
    { beat: 'Giro: "Mira," / "Resulta que" (42–58 s)', how: 'The explanation with an everyday analogy (a kitchen, a queue, a phone). Cut with a white flash at the start of the pivot.' },
    { beat: 'Remate (58–65 s)', how: 'An ironic or surprising last line that loops back to the hook. End on a close-up reaction; no "follow me" outro.' },
  ],
  voice: 'Narration: add_voiceover with the script of each beat (speed 1.1 for shorts) and use the returned durations to size the scenes; or the user records their own voice. Then: auto_captions with the word-pop look (one word at a time, bold, outlined), and normalize the voice to -14 LUFS.',
  staging: [
    'One add_story_scene clip per beat (or per 2 beats), placed back to back on the same overlay track; their joins are the cuts.',
    'Start each scene on a different camera angle; inside a scene, glide (smootherstep) from wide to an eye-level close shot (camera y ~1.5, target y ~1.2–1.4).',
    'A white flash (flashes: [t]) right after the hook and at the pivot; a shake on impacts or big reveals.',
    'Characters react: change faces on every new fact (surprised, worried, thinking, laugh); "talking" while their line is said.',
    'Keep the subject in the middle third in 9:16, so captions (bottom) and the platform interface do not cover faces.',
    'Use style "pixel" for a retro 8-bit look, "noir" for history or mystery; the same story can be restyled in one call per scene.',
  ],
  checklist: ['Words spoken in the first second?', 'Something changes on screen at least every 3 seconds?', 'A re-hook about every 10 seconds?', 'Does the last line connect back to the hook?', 'Captions readable and outside the bottom 15% in 9:16?'],
};
