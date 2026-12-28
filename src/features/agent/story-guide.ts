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
  voice: 'Narration: add_voiceover with the script of each beat (normal speed: a faster voice sounds robotic) and use the returned durations to size the scenes; or the user records their own voice. Then: auto_captions with the word-pop look (one word at a time, bold, outlined), and normalize the voice to -14 LUFS.',
  staging: [
    'Simplest, and the only way when every step is written at once (a chat answer): one add_reel_beat per beat with text (the narration) and story (the 3D scene, with every time as a fraction 0–1 of the beat). The editor speaks the line, sizes the scene to it and puts the scenes back to back.',
    'Or, step by step: one add_story_scene clip per beat (or per 2 beats), placed back to back on the same overlay track; their joins are the cuts.',
    'Start each scene on a different camera angle; inside a scene, glide (smootherstep) from wide to an eye-level close shot (camera y ~1.5, target y ~1.2–1.4).',
    'A white flash (flashes: [t]) right after the hook and at the pivot; a shake on impacts or big reveals.',
    'Characters react: change faces on every new fact (surprised, worried, thinking, laugh); "talking" while their line is said.',
    'Keep the subject in the middle third in 9:16, so captions (bottom) and the platform interface do not cover faces.',
    'Keep the shot clear: no prop (lamp, tree, sign) between the camera and the characters. Characters stand on the street or open ground (town: z between 0 and 2; houses are behind, at negative z), never inside a building.',
    'Use style "pixel" for a retro 8-bit look, "noir" for history or mystery; the same story can be restyled in one call per scene.',
  ],
  checklist: ['Words spoken in the first second?', 'Something changes on screen at least every 3 seconds?', 'A re-hook about every 10 seconds?', 'Does the last line connect back to the hook?', 'Captions readable and outside the bottom 15% in 9:16?'],
};

/** A reel made only from the user's idea: voice-over, stock footage, kinetic text and captions. */
export const REEL_GUIDE = {
  length: '15–45 seconds; 6–12 beats of one short sentence each (about 2–4 s of voice per beat).',
  steps: [
    'set_project format 9:16 (unless the user asked for another format).',
    'Write the script from the user\'s idea: beat 1 is the hook (a surprising claim or question, said in the first second), then value beats (one idea each, concrete and visual), then the payoff and a call to action. Spanish, spoken style, no hashtags or emojis in the voice text.',
    'For each beat call add_reel_beat in order with: text (what the voice says), query (2–5 English words describing a shot that literally shows that sentence: subject + action + place, e.g. "barista pouring latte art"), and a headline (2–5 words) only for the hook and 1–2 key beats.',
    'Vary the shots: close-ups, people, hands, aerials; avoid repeating the same query.',
    'Illustrated beats (the look of animated explainer shorts, no footage needed): pass scene to add_reel_beat instead of query. Pick the template that shows the sentence: icon-hero for the hook and key ideas (title 2–5 words), icon-cards for a few things at once ("✗ " crosses out what is not needed, "✓ " checks what is), chat for a request and its answer, checklist for what something does, flow for a process (idea → result), versus for before/after, presenter for a cartoon host who explains (good for the hook or the call to action). Labels of 1–3 words with fitting icon names. Vary the templates from beat to beat and do not add headline on beats with scene. Then use auto_captions with position "top" so captions do not cover the scenes, with autoKeywords true and keywords set to the figures and names that matter (they get a colored box, as in explainer shorts), and apply_video_style for the background.',
    'Technical topics (programming, formulas, software, data): the reel teaches the topic; nothing is built outside the video (no files, no web pages). Stock footage cannot show the actual content, so the footage is only the backdrop ("programmer typing laptop close up", "code on monitor dark office") and the content goes on screen: pass code to add_reel_beat (the real, correct lines for what that beat explains, short lines, with codeTitle like "app.js", "index.html" or "styles.css") on the beats that teach something; show the result (what the page would look like) with the result argument of add_reel_beat on the beat that presents it: an animated graphic of a browser window, inside the video, with the heading and rows the code renders; do not put code and result on the same beat. The viewer must be able to copy the code from the video.',
    'auto_captions with look "word-pop" (one word at a time) over the voice track A3.',
    'The last beat says the call to action and passes cta (the button text) to add_reel_beat, so the button shows exactly while it is said; add_reel_kit is NOT needed (the hook is already there).',
    'normalize the voice clips to -14 LUFS if a normalize tool is available.',
    'When the visuals and style are in place: auto_sfx (whooshes on cuts, pops on icons, a chime on the call to action), then export_cover (a frame where the main graphic is in, a 2–5 word title) and export_post_copy (title, description and hashtags for the networks).',
    'get_credits and tell the user to paste the credits in the post description when any footage needs them.',
    'Finish with get_frame at 2–3 moments to check that texts are readable over the footage.',
  ],
  style: 'Professional short-form editing: a cut every 2–4 s, motion in every shot, big bold captions in the middle third, one accent color, no more than one headline on screen at once. For a named look (collage, documental, futurista...), read list_video_styles and end with apply_video_style.',
};

/**
 * A 3D explainer video (an isometric studio diorama, the look of agency explainer videos): one
 * world per video, one add_reel_beat with explainer per sentence, so the voice, the camera and
 * what happens in the scene stay in sync and the beats join into one film.
 */
export const EXPLAINER_GUIDE = {
  length: '30–60 seconds; 6–14 beats of one sentence each (about 2.5–5 s of voice per beat).',
  steps: [
    'create_sequence from "empty" with the format asked (9:16 for Reels, TikTok and Shorts).',
    'Pick ONE world that shows the topic (list_capabilities.explainer3d: datacenter, office, factory, lab, home, store, city, stage) and keep it for the whole video; use stage for abstract ideas (money, data, phones, energy, security, launches) with a few props.',
    'Write the script: beat 1 is the hook (a surprising fact or question, spoken in the first second), then one idea per beat in the order things happen, then the payoff and a call to action. Spoken style, no hashtags or emojis.',
    'For each beat: add_reel_beat with text (the voice) and explainer {world, shots, events}, times as fractions 0–1 of the beat. Beat 1: shot establish (the whole place) and a headline of 2–5 words. Then a new shot on every beat on what the voice names: detail (close), wide (around it), orbit (circling it, for a reveal), top (from above, for a layout); establish again for the conclusion.',
    'Make things happen when they are said: highlight what the voice names, label it (2–4 words: the name or the figure), and use the events of the story (smoke → fire → spark → alarm → flow → discharge for safety; walk, point, talk, wave, celebrate for people; appear, grow, spin for props on the stage).',
    'People: they walk to an object (walk with to), point at it (point with to), talk while their idea is said, celebrate at the payoff. The camera follows a person in a wide or detail shot on them.',
    'Continuity: consecutive beats of the same world are one film. What is still happening (smoke, fire, alarm, discharge) must be said again at t 0 of the next beat to keep going; walks and things that appeared stay by themselves.',
    'Last beat: the call to action with cta (the button text) and an establish or orbit shot.',
    'auto_captions with look "word-pop", position "top" and autoKeywords true (keywords: the names and figures that matter); the 3D scene stays in the middle third, clear of captions and of the apps\' buttons.',
    'apply_video_style if the user chose a style (the scene keeps its studio look; the style sets the captions, titles and accent); auto_sfx with density "light"; export_cover on a frame with the scene in, and export_post_copy.',
    'Check 2–3 moments with get_frame.',
  ],
  style: 'Agency explainer look: one world, slow camera moves between shots (never a static frame for more than 3 s), one accent color, labels that name things, nothing written that the voice does not say.',
};
