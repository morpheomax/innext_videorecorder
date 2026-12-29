import { describe, expect, it } from 'vitest';
import { ICON_NAMES, ICON_PATHS, isIconName } from './icons';
import { buildMotionElements } from './motion-templates';
import { guessIcon, parseMark, SCENE_TEMPLATES, splitWhen } from './scene-templates';

const LONG = { title: 'Como se hace un video', items: ['✗ Camara', '✗ Microfono', '✓ Guion', 'Voz natural', 'Subtitulos'] };

describe('illustrated scene templates', () => {
  it('stay inside the frame in every format, and below the top captions in 9:16', () => {
    for (const format of ['9:16', '16:9', '1:1', '4:5'] as const) {
      for (const template of SCENE_TEMPLATES) {
        for (const params of [{}, LONG]) {
          const elements = buildMotionElements(template.id, params, format)!;
          expect(new Set(elements.map((element) => element.id)).size, template.id).toBe(elements.length);
          // The soft lights behind a scene fill the frame on purpose.
          for (const element of elements.filter((item) => !item.id.startsWith('depth-'))) {
            const where = `${template.id} ${format} ${element.id}`;
            expect(element.x - element.width / 2, where).toBeGreaterThanOrEqual(-0.001);
            expect(element.x + element.width / 2, where).toBeLessThanOrEqual(1.001);
            expect(element.y - element.height / 2, where).toBeGreaterThanOrEqual(format === '9:16' ? 0.15 : 0);
            expect(element.y + element.height / 2, where).toBeLessThanOrEqual(1);
            if (element.type === 'icon') {
              expect(isIconName(element.icon), where).toBe(true);
            }
          }
        }
      }
    }
  });

  it('checks and crosses out items marked with ✓ and ✗', () => {
    expect(parseMark('✗ Camara')).toEqual({ mark: 'no', label: 'Camara' });
    expect(parseMark('✅Listo')).toEqual({ mark: 'ok', label: 'Listo' });
    expect(parseMark('Voz')).toEqual({ mark: null, label: 'Voz' });
    const elements = buildMotionElements('icon-cards', { items: ['✗ Camara', '✓ Guion', 'Voz'] }, '9:16')!;
    expect(elements.find((element) => element.id === 'mark-1')).toMatchObject({ type: 'icon', icon: 'x' });
    expect(elements.find((element) => element.id === 'mark-2')).toMatchObject({ type: 'icon', icon: 'circle-check' });
    expect(elements.find((element) => element.id === 'mark-3')).toBeUndefined();
    expect(elements.find((element) => element.id === 'label-1')?.text).toBe('Camara');
  });

  it('uses the icons given and guesses fitting ones from the text', () => {
    expect(guessIcon('Escribe el guión')).toBe('file-text');
    expect(guessIcon('La voz')).toBe('mic');
    expect(guessIcon('Código JavaScript')).toBe('code');
    expect(guessIcon('zzz')).toBe('sparkles');
    const elements = buildMotionElements('flow', { items: ['Idea', 'Video'], icons: ['rocket', 'not-an-icon'] }, '16:9')!;
    expect(elements.find((element) => element.id === 'icon-1')?.icon).toBe('rocket');
    expect(elements.find((element) => element.id === 'icon-2')?.icon).toBe('video');
  });

  it('types the user message and fits the chat inside the phone', () => {
    const elements = buildMotionElements('chat', { title: 'Asistente', items: ['Hazme un video de por que el mar es salado', 'Claro, empiezo por el guion.'] }, '9:16')!;
    const first = elements.find((element) => element.id === 'message-1')!;
    expect(first.textAnimation?.in).toBe('typewriter');
    const second = elements.find((element) => element.id === 'message-2')!;
    expect(second.start!).toBeGreaterThan(first.start!);
    const phone = elements.find((element) => element.id === 'phone')!;
    for (const bubble of elements.filter((element) => element.id.startsWith('bubble-'))) {
      expect(bubble.y + bubble.height / 2).toBeLessThan(phone.y + phone.height / 2);
    }
  });

  it('has valid path data for every icon', () => {
    expect(ICON_NAMES.length).toBeGreaterThan(140);
    for (const name of ICON_NAMES) {
      expect(ICON_PATHS[name], name).toMatch(/^[Mm][-\d.]/);
      expect(ICON_PATHS[name], name).not.toMatch(/undefined|NaN/);
    }
  });
});

describe('premium scene templates', () => {
  it('reads timeline dates before a colon', () => {
    expect(splitWhen('1998: Primer correo')).toEqual({ when: '1998', label: 'Primer correo' });
    expect(splitWhen('Sin fecha')).toEqual({ when: '', label: 'Sin fecha' });
  });
  it('counts the stat up to its value and lights every scene from behind', () => {
    const elements = buildMotionElements('stat', { title: 'Ahorro', value: 42, suffix: ' %' }, '9:16')!;
    expect(elements.find((element) => element.id === 'number')).toMatchObject({ type: 'counter', to: 42, suffix: ' %' });
    for (const template of SCENE_TEMPLATES) {
      expect(buildMotionElements(template.id, {}, '9:16')![0].id, template.id).toBe('depth-1');
    }
  });
  it('drops a pin on each place of the map, with labels inside it that never touch', () => {
    for (const format of ['9:16', '16:9', '1:1', '4:5'] as const) {
      const elements = buildMotionElements('map', { title: 'Sucursales', items: ['Santiago', 'Valparaiso', 'Concepcion', 'Puerto Montt'] }, format)!;
      const map = elements.find((element) => element.id === 'map')!;
      const labels = elements.filter((element) => /^place-\d$/.test(element.id));
      expect(labels).toHaveLength(4);
      expect(elements.filter((element) => element.id.startsWith('route-'))).toHaveLength(3);
      for (const label of labels) {
        expect(label.x - label.width / 2, `${format} ${label.id}`).toBeGreaterThanOrEqual(map.x - map.width / 2);
        expect(label.x + label.width / 2, `${format} ${label.id}`).toBeLessThanOrEqual(map.x + map.width / 2);
        expect(label.y + label.height / 2, `${format} ${label.id}`).toBeLessThanOrEqual(map.y + map.height / 2);
      }
      labels.forEach((one, i) => labels.slice(i + 1).forEach((two) => {
        const apart = Math.abs(one.x - two.x) * 2 >= one.width + two.width || Math.abs(one.y - two.y) * 2 >= one.height + two.height;
        expect(apart, `${format} ${one.id} ${two.id}`).toBe(true);
      }));
    }
  });
  it('guesses icons for safety and data center topics', () => {
    expect(guessIcon('Fuego en el rack')).toBe('flame');
    expect(guessIcon('Agente limpio')).not.toBe('users');
  });
});
