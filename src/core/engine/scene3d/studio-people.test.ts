import { describe, expect, it } from 'vitest';
import { buildPerson, personLook } from './studio-people';

describe('3D studio people', () => {
  it('gives each variant its own look, with every hair style and casual outfit in use', () => {
    const looks = Array.from({ length: 6 }, (_, variant) => personLook(variant, 'casual'));
    expect(new Set(looks.map((look) => look.hairStyle)).size).toBe(6);
    expect(new Set(looks.map((look) => look.outfit)).size).toBe(3);
    expect(looks.some((look) => look.glasses)).toBe(true);
    expect(looks.some((look) => look.beard)).toBe(true);
    // Workers keep the hard hat; ties and headsets go with their roles.
    expect(personLook(3, 'worker').hairStyle).toBe('short');
    expect(personLook(1, 'office').tie).toBe(true);
    expect(personLook(2, 'tech').headset).toBe(true);
    expect(personLook(2, 'casual').tie).toBe(false);
  });

  it('dresses consecutive variants in different shirt colors', () => {
    const shirtOf = (variant: number) => {
      const rig = buildPerson(variant, 'casual');
      const chest = rig.torso.children[0] as unknown as { material: { color: { getHexString: () => string } } };
      return chest.material.color.getHexString();
    };
    const colors = [1, 2, 3, 4, 5].map(shirtOf);
    colors.slice(1).forEach((color, index) => expect(color).not.toBe(colors[index]));
  });
});
