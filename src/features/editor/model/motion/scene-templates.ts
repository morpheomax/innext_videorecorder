import { t } from '../../../../i18n';
/**
 * Illustrated explainer scenes: line icons, cards, a phone chat, checklists, flows and
 * comparisons that animate by themselves. Made of ordinary motion elements (shapes, texts and
 * icons), so every part stays editable. White cards with dark text read on dark and light
 * backgrounds alike; the accent color marks icons and rings.
 */
import { isIconName } from './icons';
import type { MotionTemplate, MotionTemplateParams } from './motion-templates';
import type { MotionElement } from '../../types';

const FONT = 'Inter, system-ui, sans-serif';
const INK = '#111827';
const CARD = '#ffffff';
const OK = '#22c55e';
const NO = '#ef4444';

/** Items may start with a mark: "✓ Voz" (done, green check) or "✗ Camara" (crossed out in red). */
export function parseMark(item: string): { mark: 'ok' | 'no' | null; label: string } {
  const match = /^\s*(✓|✔|✅|☑|✗|✕|✖|❌)\s*/u.exec(item);
  if (!match) {
    return { mark: null, label: item.trim() };
  }
  return { mark: /✓|✔|✅|☑/u.test(match[1]) ? 'ok' : 'no', label: item.slice(match[0].length).trim() };
}

/** Keywords (Spanish and English, without accents) to a fitting icon. */
const ICON_GUESSES: Array<[RegExp, string]> = [
  [/\b(ia|claude|gemini|chatgpt|gpt|robot|bot|asistente|ai)\b/, 'bot'],
  [/codigo|code|program|javascript|\bjs\b|html|css|python|api|funcion|script/, 'code'],
  [/terminal|consola|comando/, 'terminal'],
  [/camara|foto|camera|photo/, 'camera'],
  [/video|grab|clip|film|pelicula/, 'video'],
  [/\bvoz\b|micro|podcast|habla|narra|voice/, 'mic'],
  [/music|cancion|song/, 'music'],
  [/sonido|audio|sound|volumen/, 'volume-2'],
  [/guion|texto|escrib|articulo|script|document|nota/, 'file-text'],
  [/idea|truco|tip|consejo/, 'lightbulb'],
  [/cerebro|pensar|mente|brain/, 'brain'],
  [/base de datos|database|datos|data/, 'database'],
  [/nube|cloud/, 'cloud'],
  [/web|internet|pagina|sitio|navegador|online/, 'globe'],
  [/celular|movil|telefono|phone|\bapp\b|aplicacion/, 'smartphone'],
  [/computador|ordenador|laptop|\bpc\b|notebook/, 'laptop'],
  [/chat|mensaje|comenta|message/, 'message-circle'],
  [/correo|email|mail/, 'mail'],
  [/busca|fuente|search|investig/, 'search'],
  [/dinero|precio|pago|pagar|money|ingreso|gana/, 'dollar-sign'],
  [/\bcafe\b|cafes\b|coffee|espresso|taza/, 'coffee'],
  [/tienda|negocio|cafeteria|local|store|emprend/, 'store'],
  [/compra|carrito|cart|shop/, 'shopping-cart'],
  [/crec|aument|viral|sube|grow|alcance|vistas/, 'trending-up'],
  [/baja|cae|perd|pierde|drop/, 'trending-down'],
  [/meta|objetivo|target|foco/, 'target'],
  [/rapid|velocidad|energia|fast|instant/, 'zap'],
  [/lanz|empez|inicio|start|launch|despega/, 'rocket'],
  [/tiempo|minuto|hora|segundo|time/, 'clock'],
  [/fecha|calendario|\bdia\b|semana|date/, 'calendar'],
  [/seguridad|privacidad|seguro|protege|secure/, 'shield'],
  [/clave|contrasena|password|key/, 'key'],
  [/edita|edicion|corta|recort|montaje|edit/, 'scissors'],
  [/disen|estilo|color|dibuj|anima|arte|design/, 'palette'],
  [/public|compart|redes|social|share/, 'share-2'],
  [/usuario|persona|cliente|gente|audiencia|seguidor|equipo|users|people/, 'users'],
  [/like|me gusta|corazon|amor|love/, 'heart'],
  [/estrella|calidad|favorit|star|review|resena/, 'star'],
  [/premio|exito|ganador|trophy|logro/, 'trophy'],
  [/aprend|curso|estudi|clase|learn/, 'graduation-cap'],
  [/libro|leer|guia|book/, 'book-open'],
  [/salud|medic|doctor/, 'stethoscope'],
  [/comida|receta|cocina|food/, 'utensils'],
  [/casa|hogar|home/, 'house'],
  [/trabajo|empresa|oficina|work|job/, 'briefcase'],
  [/config|ajuste|setting/, 'settings'],
  [/herramienta|tool/, 'wrench'],
  [/lista|paso|step|checklist/, 'list-checks'],
  [/mapa|lugar|ubicacion|map/, 'map-pin'],
  [/descarg|download/, 'download'],
  [/portada|imagen|miniatura|image|thumbnail/, 'image'],
  [/error|problema|cuidado|alerta|warning/, 'alert'],
  [/pregunta|duda|por que|como|\?/, 'help'],
  [/listo|hecho|done|ok\b|final/, 'circle-check'],
  [/regalo|gratis|free|gift/, 'gift'],
  [/notifica|aviso|alerta|bell/, 'bell'],
  [/sol\b|cielo|clima|sun/, 'sun'],
  [/hirv|calient|fuego|quema|hot\b|fire/, 'flame'],
  [/desayun|pan\b|comer|estomago|breakfast/, 'utensils'],
  [/agua|mar|lluvia|water|llave|grifo|ducha|riego|riega/, 'droplet'],
];

export function guessIcon(label: string) {
  const text = label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return ICON_GUESSES.find(([pattern]) => pattern.test(text))?.[1] ?? 'sparkles';
}

function iconFor(p: MotionTemplateParams, index: number, label: string) {
  const name = p.icons?.[index];
  return isIconName(name) ? name : guessIcon(label);
}

function listOf(p: MotionTemplateParams, fallback: string[], max: number) {
  return (p.items?.length ? p.items : fallback).slice(0, max);
}

export const SCENE_TEMPLATES: MotionTemplate[] = [
  {
    id: 'icon-hero',
    label: t('Icono grande'),
    hint: t('Un icono que aparece en un circulo luminoso, con titular'),
    duration: 3.5,
    defaults: { title: t('Una sola idea'), subtitle: t('explicada en segundos') },
    build: (p, c) => {
      const icon = iconFor(p, 0, `${p.title ?? ''} ${p.subtitle ?? ''}`);
      const d = c.m * (c.portrait ? 0.5 : 0.34);
      const cy = c.portrait ? 0.4 : 0.38;
      const size = Math.round(c.m * (c.portrait ? 0.085 : 0.075));
      // Display fonts of some styles are wide (uppercase, monospace): budget the title's lines generously.
      const titleLines = Math.max(1, Math.ceil(((p.title ?? '').length * size * 0.64) / (c.width * 0.88)));
      const titleY = cy + c.fy(d * 0.62 + size * (0.5 + 0.6 * titleLines));
      return [
        { id: 'glow', paint: 'accent', type: 'ellipse', x: 0.5, y: cy, width: c.fx(d * 1.4), height: c.fy(d * 1.4), color: p.accentColor, opacity: 0.12, in: 'zoom', out: 'fade', animDuration: 0.6, loop: 'pulse' },
        { id: 'disc', paint: 'accent', type: 'ellipse', x: 0.5, y: cy, width: c.fx(d), height: c.fy(d), color: p.accentColor, opacity: 0.22, in: 'pop', out: 'fade', animDuration: 0.45 },
        { id: 'accent', paint: 'accent', type: 'ellipse', x: 0.5, y: cy, width: c.fx(d), height: c.fy(d), color: 'transparent', strokeColor: p.accentColor, strokeWidth: Math.max(3, d * 0.018), in: 'pop', out: 'fade', animDuration: 0.45 },
        { paint: 'ink', id: 'icon', type: 'icon', icon, x: 0.5, y: cy, width: c.fx(d * 0.48), height: c.fy(d * 0.48), color: p.textColor, strokeWidth: 1.8, start: 0.2, in: 'pop', out: 'fade', animDuration: 0.45, loop: 'float' },
        { paint: 'ink', id: 'title', type: 'text', x: 0.5, y: titleY, width: 0.88, height: c.fy(size * 1.3), text: p.title, fontSize: size, fontWeight: 800, fontFamily: FONT, color: p.textColor, shadow: true, start: 0.4, textAnimation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.1, duration: 0.35 } },
        ...(p.subtitle
          ? [{ paint: 'ink', id: 'subtitle', type: 'text', x: 0.5, y: titleY + c.fy(size * (0.65 * titleLines + 0.6)), width: 0.84, height: c.fy(size * 0.7), text: p.subtitle, fontSize: Math.round(size * 0.5), fontWeight: 500, fontFamily: FONT, color: p.textColor, opacity: 0.85, start: 0.8, in: 'rise', out: 'fade', animDuration: 0.45 } satisfies MotionElement]
          : []),
      ];
    },
  },
  {
    id: 'icon-cards',
    label: t('Tarjetas con iconos'),
    hint: t('Tarjetas que aparecen una a una; "✓ texto" marca listo y "✗ texto" tacha'),
    duration: 4.5,
    defaults: { title: '', items: ['Idea', 'Guion', 'Voz', 'Video'] },
    build: (p, c) => {
      const items = listOf(p, ['Idea', 'Guion', 'Voz', 'Video'], c.portrait ? 5 : 4).map(parseMark);
      const titleSize = Math.round(c.m * (c.portrait ? 0.075 : 0.065));
      const elements: MotionElement[] = [];
      const hasTitle = Boolean(p.title?.trim());
      if (c.portrait) {
        const cardW = 0.82;
        const titleBlock = hasTitle ? titleSize * 2.2 : 0;
        // Tall formats that are not that tall (4:5) shrink the cards to fit.
        const cardH = Math.min(c.m * 0.15, (c.height * 0.78 - titleBlock) / (items.length + 0.26 * (items.length - 1)));
        const gap = cardH * 0.26;
        const total = items.length * cardH + (items.length - 1) * gap + titleBlock;
        const top = Math.max(c.height * 0.17, c.height * 0.17 + (c.height * 0.8 - total) / 2);
        if (hasTitle) {
          elements.push({ paint: 'ink', id: 'title', type: 'text', x: 0.5, y: c.fy(top + titleSize * 0.7), width: 0.9, height: c.fy(titleSize * 1.3), text: p.title, fontSize: titleSize, fontWeight: 800, fontFamily: FONT, color: p.textColor, shadow: true, textAnimation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.1, duration: 0.35 } });
        }
        const left = 0.5 - cardW / 2;
        items.forEach(({ mark, label }, index) => {
          const y = c.fy(top + titleBlock + index * (cardH + gap) + cardH / 2);
          const start = 0.3 + index * 0.35;
          const iconX = left + c.fx(cardH * 0.55);
          const labelW = cardW - c.fx(cardH * 1.35);
          elements.push(
            { id: `card-${index + 1}`, type: 'rect', x: 0.5, y, width: cardW, height: c.fy(cardH), color: CARD, radius: cardH * 0.22, shadow: true, start, in: 'pop', out: 'fade', animDuration: 0.35 },
            { id: `tint-${index + 1}`, paint: 'accent', type: 'ellipse', x: iconX, y, width: c.fx(cardH * 0.66), height: c.fy(cardH * 0.66), color: p.accentColor, opacity: 0.2, start, in: 'pop', out: 'fade', animDuration: 0.35 },
            { id: `icon-${index + 1}`, type: 'icon', icon: iconFor(p, index, label), x: iconX, y, width: c.fx(cardH * 0.4), height: c.fy(cardH * 0.4), color: INK, strokeWidth: 2.2, start: start + 0.1, in: 'pop', out: 'fade', animDuration: 0.35 },
            { id: `label-${index + 1}`, type: 'text', x: left + c.fx(cardH * 1.1) + labelW / 2, y, width: labelW, height: c.fy(cardH * 0.6), text: label, fontSize: Math.round(cardH * 0.3), fontWeight: 700, fontFamily: FONT, color: INK, align: 'left', opacity: mark === 'no' ? 0.55 : 1, start: start + 0.1, in: 'slide-left', out: 'fade', animDuration: 0.35 },
          );
          if (mark === 'no') {
            elements.push({ id: `mark-${index + 1}`, type: 'icon', icon: 'x', x: iconX, y, width: c.fx(cardH * 0.7), height: c.fy(cardH * 0.7), color: NO, strokeWidth: 3, start: start + 0.45, in: 'pop', out: 'fade', animDuration: 0.3 });
          } else if (mark === 'ok') {
            elements.push({ id: `mark-${index + 1}`, type: 'icon', icon: 'circle-check', x: 0.5 + cardW / 2 - c.fx(cardH * 0.45), y, width: c.fx(cardH * 0.4), height: c.fy(cardH * 0.4), color: OK, strokeWidth: 2.6, start: start + 0.45, in: 'pop', out: 'fade', animDuration: 0.3 });
          }
        });
        return elements;
      }
      const gap = 0.03;
      const cardW = Math.min(0.22, (0.88 - gap * (items.length - 1)) / items.length);
      const cardH = c.m * 0.46;
      const cy = hasTitle ? 0.58 : 0.5;
      if (hasTitle) {
        elements.push({ paint: 'ink', id: 'title', type: 'text', x: 0.5, y: cy - c.fy(cardH / 2 + titleSize * 1.1), width: 0.9, height: c.fy(titleSize * 1.3), text: p.title, fontSize: titleSize, fontWeight: 800, fontFamily: FONT, color: p.textColor, shadow: true, textAnimation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.1, duration: 0.35 } });
      }
      const rowW = items.length * cardW + (items.length - 1) * gap;
      items.forEach(({ mark, label }, index) => {
        const x = 0.5 - rowW / 2 + cardW / 2 + index * (cardW + gap);
        const start = 0.3 + index * 0.35;
        const iconY = cy - c.fy(cardH * 0.12);
        const disc = Math.min(cardH * 0.42, c.width * cardW * 0.6);
        elements.push(
          { id: `card-${index + 1}`, type: 'rect', x, y: cy, width: cardW, height: c.fy(cardH), color: CARD, radius: cardH * 0.1, shadow: true, start, in: 'pop', out: 'fade', animDuration: 0.35 },
          { id: `tint-${index + 1}`, paint: 'accent', type: 'ellipse', x, y: iconY, width: c.fx(disc), height: c.fy(disc), color: p.accentColor, opacity: 0.2, start, in: 'pop', out: 'fade', animDuration: 0.35 },
          { id: `icon-${index + 1}`, type: 'icon', icon: iconFor(p, index, label), x, y: iconY, width: c.fx(disc * 0.56), height: c.fy(disc * 0.56), color: INK, strokeWidth: 2, start: start + 0.1, in: 'pop', out: 'fade', animDuration: 0.35 },
          { id: `label-${index + 1}`, type: 'text', x, y: cy + c.fy(cardH * 0.3), width: cardW * 0.9, height: c.fy(cardH * 0.2), text: label, fontSize: Math.round(c.m * 0.042), fontWeight: 700, fontFamily: FONT, color: INK, opacity: mark === 'no' ? 0.55 : 1, start: start + 0.1, in: 'rise', out: 'fade', animDuration: 0.35 },
        );
        if (mark === 'no') {
          elements.push({ id: `mark-${index + 1}`, type: 'icon', icon: 'x', x, y: iconY, width: c.fx(disc * 0.9), height: c.fy(disc * 0.9), color: NO, strokeWidth: 3, start: start + 0.45, in: 'pop', out: 'fade', animDuration: 0.3 });
        } else if (mark === 'ok') {
          elements.push({ id: `mark-${index + 1}`, type: 'icon', icon: 'circle-check', x: x + cardW / 2 - c.fx(cardH * 0.12), y: cy - c.fy(cardH * 0.38), width: c.fx(cardH * 0.14), height: c.fy(cardH * 0.14), color: OK, strokeWidth: 2.6, start: start + 0.45, in: 'pop', out: 'fade', animDuration: 0.3 });
        }
      });
      return elements;
    },
  },
  {
    id: 'chat',
    label: t('Chat en un celular'),
    hint: t('Un celular con mensajes que se escriben solos: tu pregunta y la respuesta'),
    duration: 5,
    defaults: { title: t('Asistente'), items: [t('Hazme un video de por que el cielo es azul'), t('Claro: primero el guion, luego la voz y las escenas.')] },
    build: (p, c) => {
      const messages = listOf(p, ['Hola', t('Hola, ¿en que te ayudo?')], 4);
      const phoneH = c.portrait ? Math.min(c.height * 0.64, c.width * 0.78 * 2) : c.height * 0.86;
      const phoneW = c.portrait ? c.width * 0.78 : phoneH * 0.5;
      const cy = c.portrait ? 0.53 : 0.5;
      const pad = phoneW * 0.045;
      const screenW = phoneW - pad * 2;
      const screenH = phoneH - pad * 2;
      const screenTop = c.height * cy - screenH / 2;
      const font = Math.round(phoneW * (c.portrait ? 0.058 : 0.052));
      const headerH = font * 2.6;
      const elements: MotionElement[] = [
        { id: 'phone', type: 'rect', x: 0.5, y: cy, width: c.fx(phoneW), height: c.fy(phoneH), color: '#0b1220', radius: phoneW * 0.12, strokeColor: '#334155', strokeWidth: Math.max(3, phoneW * 0.01), shadow: true, in: 'rise', out: 'fade', animDuration: 0.45 },
        { id: 'screen', type: 'rect', x: 0.5, y: cy, width: c.fx(screenW), height: c.fy(screenH), color: '#f8fafc', radius: phoneW * 0.09, in: 'rise', out: 'fade', animDuration: 0.45 },
        { id: 'accent', paint: 'accent', type: 'ellipse', x: 0.5 - c.fx(screenW / 2 - font * 1.2), y: c.fy(screenTop + headerH * 0.55), width: c.fx(font * 0.55), height: c.fy(font * 0.55), color: p.accentColor, start: 0.2, in: 'pop', out: 'fade', animDuration: 0.3 },
        { id: 'header', type: 'text', x: 0.5 - c.fx(screenW / 2 - font * 1.8) + c.fx(screenW * 0.35), y: c.fy(screenTop + headerH * 0.55), width: c.fx(screenW * 0.7), height: c.fy(font * 1.3), text: p.title ?? t('Asistente'), fontSize: Math.round(font * 0.95), fontWeight: 700, fontFamily: FONT, color: INK, align: 'left', start: 0.2, in: 'fade', out: 'fade', animDuration: 0.3 },
        { id: 'divider', type: 'rect', x: 0.5, y: c.fy(screenTop + headerH), width: c.fx(screenW), height: c.fy(Math.max(1, font * 0.06)), color: '#e2e8f0', start: 0.2, in: 'fade', out: 'fade', animDuration: 0.3 },
      ];
      const maxBubble = screenW * 0.8;
      let y = screenTop + headerH + font * 1.1;
      let at = 0.55;
      messages.forEach((message, index) => {
        const mine = index % 2 === 0;
        const perLine = Math.max(8, Math.floor((maxBubble - font * 1.4) / (font * 0.55)));
        const lines = Math.max(1, Math.ceil((message.length * 1.08) / perLine));
        const bubbleW = Math.min(maxBubble, message.length * font * 0.55 + font * 1.6);
        const bubbleH = lines * font * 1.35 + font * 1.1;
        if (y + bubbleH > screenTop + screenH - font) {
          return;
        }
        const x = mine ? 0.5 + c.fx(screenW / 2 - font * 0.7 - bubbleW / 2) : 0.5 - c.fx(screenW / 2 - font * 0.7 - bubbleW / 2);
        const by = c.fy(y + bubbleH / 2);
        const stagger = mine ? Math.min(0.045, 1.4 / Math.max(1, message.length)) : 0.07;
        elements.push(
          { id: `bubble-${index + 1}`, type: 'rect', x, y: by, width: c.fx(bubbleW), height: c.fy(bubbleH), color: mine ? '#2563eb' : '#e2e8f0', radius: font * 0.8, start: at, in: 'pop', out: 'fade', animDuration: 0.3 },
          {
            id: `message-${index + 1}`,
            type: 'text',
            x,
            y: by,
            width: c.fx(bubbleW - font * 1.2),
            height: c.fy(bubbleH - font * 0.6),
            text: message,
            fontSize: font,
            fontWeight: 500,
            fontFamily: FONT,
            color: mine ? '#ffffff' : INK,
            align: 'left',
            start: at + 0.15,
            textAnimation: mine ? { in: 'typewriter', unit: 'letter', stagger, duration: 0.01 } : { in: 'fade', unit: 'word', stagger, duration: 0.2 },
          },
        );
        const units = mine ? message.length : message.split(/\s+/).length;
        at += 0.15 + units * stagger + (mine ? 0.45 : 0.6);
        y += bubbleH + font * 0.8;
      });
      return elements;
    },
  },
  {
    id: 'checklist',
    label: t('Lista que se marca'),
    hint: t('Una lista en una tarjeta: cada punto se marca con un check'),
    duration: 4.5,
    defaults: { title: t('Lo que hace'), items: ['Guion', 'Voz', 'Escenas', 'Subtitulos'] },
    build: (p, c) => {
      const items = listOf(p, ['Paso uno', 'Paso dos', 'Paso tres'], 6).map((item) => parseMark(item).label);
      const panelW = c.portrait ? 0.84 : 0.5;
      const rowH = c.m * (c.portrait ? 0.115 : 0.1);
      const font = Math.round(rowH * 0.38);
      const titleSize = Math.round(rowH * 0.5);
      const hasTitle = Boolean(p.title?.trim());
      const titleH = hasTitle ? titleSize * 2.2 : 0;
      const panelH = titleH + items.length * rowH + rowH * 0.6;
      const cy = c.portrait ? 0.52 : 0.5;
      const top = c.height * cy - panelH / 2;
      const left = 0.5 - panelW / 2;
      const pad = rowH * 0.55;
      const elements: MotionElement[] = [{ id: 'panel', type: 'rect', x: 0.5, y: cy, width: panelW, height: c.fy(panelH), color: CARD, radius: rowH * 0.3, shadow: true, in: 'zoom', out: 'fade', animDuration: 0.4 }];
      if (hasTitle) {
        elements.push({ id: 'title', type: 'text', x: 0.5, y: c.fy(top + titleH * 0.55), width: panelW - c.fx(pad * 2), height: c.fy(titleSize * 1.3), text: p.title, fontSize: titleSize, fontWeight: 800, fontFamily: FONT, color: INK, align: 'left', start: 0.2, in: 'rise', out: 'fade', animDuration: 0.4 });
      }
      items.forEach((label, index) => {
        const y = c.fy(top + titleH + rowH * 0.3 + rowH * (index + 0.5));
        const start = 0.5 + index * 0.5;
        const boxX = left + c.fx(pad + rowH * 0.25);
        const box = rowH * 0.5;
        elements.push(
          { id: `box-${index + 1}`, type: 'ellipse', x: boxX, y, width: c.fx(box), height: c.fy(box), color: 'transparent', strokeColor: '#cbd5e1', strokeWidth: Math.max(2, box * 0.08), start: start - 0.2, in: 'fade', out: 'fade', animDuration: 0.25 },
          { id: `done-${index + 1}`, type: 'ellipse', x: boxX, y, width: c.fx(box), height: c.fy(box), color: OK, start: start + 0.2, in: 'pop', out: 'fade', animDuration: 0.3 },
          { id: `check-${index + 1}`, type: 'icon', icon: 'check', x: boxX, y, width: c.fx(box * 0.62), height: c.fy(box * 0.62), color: '#ffffff', strokeWidth: 3.2, start: start + 0.25, in: 'pop', out: 'fade', animDuration: 0.3 },
          { id: `item-${index + 1}`, type: 'text', x: boxX + c.fx(box * 0.9) + (panelW - c.fx(pad * 2 + box * 1.6)) / 2, y, width: panelW - c.fx(pad * 2 + box * 1.6), height: c.fy(rowH * 0.7), text: label, fontSize: font, fontWeight: 600, fontFamily: FONT, color: INK, align: 'left', start: start - 0.2, in: 'slide-left', out: 'fade', animDuration: 0.3 },
        );
      });
      return elements;
    },
  },
  {
    id: 'flow',
    label: t('Flujo de pasos'),
    hint: t('Iconos unidos por flechas: de la idea al resultado'),
    duration: 5,
    defaults: { title: '', items: ['Idea', 'Guion', 'Voz', 'Video'] },
    build: (p, c) => {
      const items = listOf(p, ['Idea', 'Proceso', 'Resultado'], c.portrait ? 4 : 5).map((item) => parseMark(item).label);
      const elements: MotionElement[] = [];
      const titleSize = Math.round(c.m * (c.portrait ? 0.075 : 0.065));
      const hasTitle = Boolean(p.title?.trim());
      const titleRoom = hasTitle ? titleSize * 2.2 : 0;
      const node = c.portrait ? Math.min(c.m * 0.2, (c.height * 0.78 - titleRoom) / (items.length + 0.55 * (items.length - 1))) : c.m * 0.17;
      const font = Math.round(c.m * (c.portrait ? 0.055 : 0.042));
      const step = 0.6;
      const nodeAt = (index: number, x: number, y: number, label: string, labelBox: Pick<MotionElement, 'x' | 'y' | 'width' | 'align'>) => {
        const start = 0.3 + index * step;
        elements.push(
          { id: `tint-${index + 1}`, paint: 'accent', type: 'ellipse', x, y, width: c.fx(node), height: c.fy(node), color: p.accentColor, opacity: 0.2, start, in: 'pop', out: 'fade', animDuration: 0.35 },
          { id: `ring-${index + 1}`, paint: 'accent', type: 'ellipse', x, y, width: c.fx(node), height: c.fy(node), color: 'transparent', strokeColor: p.accentColor, strokeWidth: Math.max(3, node * 0.03), start, in: 'pop', out: 'fade', animDuration: 0.35 },
          { paint: 'ink', id: `icon-${index + 1}`, type: 'icon', icon: iconFor(p, index, label), x, y, width: c.fx(node * 0.46), height: c.fy(node * 0.46), color: p.textColor, strokeWidth: 2, start: start + 0.1, in: 'pop', out: 'fade', animDuration: 0.35 },
          { paint: 'ink', id: `label-${index + 1}`, type: 'text', ...labelBox, height: c.fy(font * 1.4), text: label, fontSize: font, fontWeight: 700, fontFamily: FONT, color: p.textColor, shadow: true, start: start + 0.15, in: 'rise', out: 'fade', animDuration: 0.35 },
        );
      };
      if (c.portrait) {
        const titleBlock = hasTitle ? titleSize * 2.2 : 0;
        const gap = node * 0.55;
        const total = items.length * node + (items.length - 1) * gap + titleBlock;
        const top = Math.max(c.height * 0.17, c.height * 0.17 + (c.height * 0.8 - total) / 2);
        if (hasTitle) {
          elements.push({ paint: 'ink', id: 'title', type: 'text', x: 0.5, y: c.fy(top + titleSize * 0.7), width: 0.9, height: c.fy(titleSize * 1.3), text: p.title, fontSize: titleSize, fontWeight: 800, fontFamily: FONT, color: p.textColor, shadow: true, textAnimation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.1, duration: 0.35 } });
        }
        const x = 0.3;
        items.forEach((label, index) => {
          const y = top + titleBlock + index * (node + gap) + node / 2;
          const labelW = 0.9 - x - c.fx(node * 0.25);
          nodeAt(index, x, c.fy(y), label, { x: x + c.fx(node * 0.7) + labelW / 2, y: c.fy(y), width: labelW, align: 'left' });
          if (index < items.length - 1) {
            elements.push({ paint: 'ink', id: `arrow-${index + 1}`, type: 'icon', icon: 'arrow-down', x, y: c.fy(y + node / 2 + gap / 2), width: c.fx(gap * 0.7), height: c.fy(gap * 0.7), color: p.textColor, opacity: 0.75, strokeWidth: 2.4, start: 0.3 + index * step + 0.4, in: 'drop', out: 'fade', animDuration: 0.3 });
          }
        });
        return elements;
      }
      const cy = hasTitle ? 0.54 : 0.48;
      if (hasTitle) {
        elements.push({ paint: 'ink', id: 'title', type: 'text', x: 0.5, y: cy - c.fy(node * 0.5 + titleSize * 1.6), width: 0.9, height: c.fy(titleSize * 1.3), text: p.title, fontSize: titleSize, fontWeight: 800, fontFamily: FONT, color: p.textColor, shadow: true, textAnimation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.1, duration: 0.35 } });
      }
      const span = 0.8;
      const gapX = items.length > 1 ? span / (items.length - 1) : 0;
      items.forEach((label, index) => {
        const x = items.length > 1 ? 0.5 - span / 2 + index * gapX : 0.5;
        nodeAt(index, x, cy, label, { x, y: cy + c.fy(node * 0.5 + font * 1.2), width: Math.min(Math.max(0.14, gapX * 0.95), 2 * Math.min(x, 1 - x) - 0.01), align: 'center' });
        if (index < items.length - 1) {
          elements.push({ paint: 'ink', id: `arrow-${index + 1}`, type: 'icon', icon: 'arrow-right', x: x + gapX / 2, y: cy, width: c.fx(node * 0.34), height: c.fy(node * 0.34), color: p.textColor, opacity: 0.75, strokeWidth: 2.4, start: 0.3 + index * step + 0.4, in: 'slide-right', out: 'fade', animDuration: 0.3 });
        }
      });
      return elements;
    },
  },
  {
    id: 'versus',
    label: t('Antes y despues'),
    hint: t('Dos tarjetas comparadas: la primera tachada en rojo, la segunda con check verde'),
    duration: 4,
    defaults: { title: '', items: [t('Sin sonido'), t('Con sonido')] },
    build: (p, c) => {
      const [first = 'Antes', second = 'Despues'] = listOf(p, ['Antes', 'Despues'], 2).map((item) => parseMark(item).label);
      const hasTitle = Boolean(p.title?.trim());
      const titleSize = Math.round(c.m * (c.portrait ? 0.075 : 0.065));
      const font = Math.round(c.m * (c.portrait ? 0.06 : 0.05));
      const panelW = c.portrait ? 0.78 : 0.36;
      const panelH = c.portrait ? c.height * 0.27 : c.height * 0.5;
      const centers = c.portrait ? [{ x: 0.5, y: hasTitle ? 0.44 : 0.37 }, { x: 0.5, y: hasTitle ? 0.77 : 0.7 }] : [{ x: 0.28, y: hasTitle ? 0.58 : 0.52 }, { x: 0.72, y: hasTitle ? 0.58 : 0.52 }];
      const elements: MotionElement[] = [];
      if (hasTitle) {
        elements.push({ paint: 'ink', id: 'title', type: 'text', x: 0.5, y: c.portrait ? 0.24 : 0.17, width: 0.9, height: c.fy(titleSize * 1.3), text: p.title, fontSize: titleSize, fontWeight: 800, fontFamily: FONT, color: p.textColor, shadow: true, textAnimation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.1, duration: 0.35 } });
      }
      const iconSize = Math.min(panelH * 0.42, c.width * panelW * 0.4);
      [first, second].forEach((label, index) => {
        const { x, y } = centers[index];
        const start = index === 0 ? 0.3 : 1.1;
        const good = index === 1;
        const badge = Math.min(panelH * 0.24, c.m * 0.11);
        elements.push(
          { id: `panel-${index + 1}`, type: 'rect', x, y, width: panelW, height: c.fy(panelH), color: CARD, radius: panelH * 0.08, shadow: true, start, in: index === 0 ? 'slide-right' : 'slide-left', out: 'fade', animDuration: 0.4 },
          { id: `icon-${index + 1}`, type: 'icon', icon: iconFor(p, index, label), x, y: y - c.fy(panelH * 0.1), width: c.fx(iconSize), height: c.fy(iconSize), color: good ? INK : '#94a3b8', strokeWidth: 2, start: start + 0.15, in: 'pop', out: 'fade', animDuration: 0.35 },
          { id: `label-${index + 1}`, type: 'text', x, y: y + c.fy(panelH * 0.3), width: panelW * 0.9, height: c.fy(font * 1.4), text: label, fontSize: font, fontWeight: 800, fontFamily: FONT, color: good ? INK : '#64748b', start: start + 0.2, in: 'rise', out: 'fade', animDuration: 0.35 },
          { id: `badge-${index + 1}`, type: 'ellipse', x: x + panelW / 2 - c.fx(badge * 0.35), y: y - c.fy(panelH / 2 - badge * 0.35), width: c.fx(badge), height: c.fy(badge), color: good ? OK : NO, shadow: true, start: start + 0.45, in: 'pop', out: 'fade', animDuration: 0.3 },
          { id: `mark-${index + 1}`, type: 'icon', icon: good ? 'check' : 'x', x: x + panelW / 2 - c.fx(badge * 0.35), y: y - c.fy(panelH / 2 - badge * 0.35), width: c.fx(badge * 0.6), height: c.fy(badge * 0.6), color: '#ffffff', strokeWidth: 3.2, start: start + 0.5, in: 'pop', out: 'fade', animDuration: 0.3 },
        );
      });
      const vs = c.m * 0.13;
      const mid = { x: (centers[0].x + centers[1].x) / 2, y: (centers[0].y + centers[1].y) / 2 };
      elements.push(
        { id: 'vs-disc', type: 'ellipse', x: mid.x, y: mid.y, width: c.fx(vs), height: c.fy(vs), color: INK, strokeColor: '#ffffff', strokeWidth: Math.max(3, vs * 0.05), start: 0.8, in: 'pop', out: 'fade', animDuration: 0.3 },
        { id: 'vs', type: 'text', x: mid.x, y: mid.y, width: c.fx(vs), height: c.fy(vs * 0.5), text: 'VS', fontSize: Math.round(vs * 0.36), fontWeight: 900, fontFamily: FONT, color: '#ffffff', start: 0.8, in: 'pop', out: 'fade', animDuration: 0.3 },
      );
      return elements;
    },
  },
  {
    id: 'presenter',
    label: t('Presentador'),
    hint: t('Un personaje en caricatura que habla y senala una tarjeta con la idea'),
    duration: 4,
    defaults: { title: t('Te explico en 30 segundos') },
    build: (p, c) => {
      const lines = (p.items ?? []).slice(0, 4).map((item) => `• ${parseMark(item).label}`);
      const size = Math.round(c.m * (c.portrait ? 0.07 : 0.06));
      const small = Math.round(size * 0.55);
      const cardW = c.portrait ? 0.84 : 0.52;
      const cardX = c.portrait ? 0.5 : 0.64;
      const textW = cardW - c.fx(size * 1.1);
      // Title lines budgeted from its length (display fonts of some styles are wide).
      const titleLines = Math.max(1, Math.ceil(((p.title ?? '').length * size * 0.6) / (c.width * textW)));
      const bodyLines = (p.subtitle ? Math.ceil((p.subtitle.length * small * 0.55) / (c.width * textW)) : 0) + lines.length;
      const cardH = size * (1.3 * titleLines + 1) + small * 1.45 * bodyLines;
      const cardY = c.portrait ? 0.17 + c.fy(cardH) / 2 + 0.02 : 0.44;
      const top = c.height * cardY - cardH / 2;
      // The character stands under the card (portrait) or at its left (landscape).
      // Feet above the call-to-action button (y 0.7 in 9:16, 0.82 otherwise), so both fit in the last beat.
      const charH = c.portrait ? 0.3 : Math.min(0.62, (0.34 * c.width) / (0.6 * c.height));
      const charW = c.fx(c.height * charH * 0.6);
      const charX = c.portrait ? 0.3 : charW / 2 + 0.02;
      const charY = c.portrait ? 0.655 - charH / 2 : 0.76 - charH / 2;
      const tail = size * 0.7;
      const elements: MotionElement[] = [
        { id: 'presenter', type: 'character', pose: 'point', x: charX, y: charY, width: charW, height: charH, in: 'rise', out: 'fade', animDuration: 0.5 },
        {
          id: 'tail',
          type: 'rect',
          x: c.portrait ? charX + 0.06 : cardX - cardW / 2 + c.fx(tail * 0.2),
          y: c.portrait ? c.fy(top + cardH) : 0.56,
          width: c.fx(tail),
          height: c.fy(tail),
          rotation: 45,
          color: CARD,
          start: 0.3,
          in: 'pop',
          out: 'fade',
          animDuration: 0.35,
        },
        { id: 'card', type: 'rect', x: cardX, y: cardY, width: cardW, height: c.fy(cardH), color: CARD, radius: size * 0.5, shadow: true, start: 0.3, in: 'pop', out: 'fade', animDuration: 0.4 },
        {
          id: 'title',
          type: 'text',
          x: cardX,
          y: c.fy(top + size * (0.5 + 0.65 * titleLines)),
          width: textW,
          height: c.fy(size * 1.3 * titleLines),
          text: p.title,
          fontSize: size,
          fontWeight: 800,
          fontFamily: FONT,
          color: INK,
          start: 0.55,
          textAnimation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.09, duration: 0.3 },
        },
      ];
      const body = [p.subtitle, ...lines].filter(Boolean).join('\n');
      if (body) {
        elements.push({
          id: 'subtitle',
          type: 'text',
          x: cardX,
          y: c.fy(top + size * (0.5 + 1.3 * titleLines) + small * (0.4 + 0.72 * bodyLines)),
          width: textW,
          height: c.fy(small * 1.45 * bodyLines),
          text: body,
          fontSize: small,
          fontWeight: 500,
          fontFamily: FONT,
          color: INK,
          opacity: 0.75,
          start: 1,
          in: 'rise',
          out: 'fade',
          animDuration: 0.4,
        });
      }
      return elements;
    },
  },
];
