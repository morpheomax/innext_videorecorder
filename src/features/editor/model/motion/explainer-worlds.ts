import { t } from '../../../../i18n';
/**
 * The worlds of the 3D explainer studio: a room (or an open lot) and its named objects, laid out
 * so the isometric camera (from the front right, above) sees the back and left walls and every
 * object's front. Pure data: positions in meters, y up, the floor at y = 0, rotation in degrees
 * around the vertical axis (0 = the object faces +z, toward the camera).
 */
import type { Vec3 } from './scene3d';

export type ExplainerWorld = 'datacenter' | 'office' | 'factory' | 'lab' | 'home' | 'store' | 'city' | 'stage';

export type ExplainerObjectKind =
  | 'rack' | 'cylinder' | 'nozzle' | 'detector' | 'panel' | 'strobe' | 'door' | 'person'
  | 'desk' | 'chair' | 'table' | 'plant' | 'shelf' | 'window' | 'whiteboard'
  | 'sofa' | 'tv' | 'kitchen' | 'lamp'
  | 'bench' | 'flask' | 'microscope' | 'hood'
  | 'machine' | 'conveyor' | 'robot' | 'tank' | 'box'
  | 'counter' | 'fridge' | 'cart'
  | 'building' | 'house' | 'tree' | 'car' | 'solar' | 'turbine'
  | 'chart' | 'coins' | 'phone' | 'globe' | 'battery' | 'laptop' | 'bulb' | 'gear' | 'shield' | 'rocket';

/** Outfit of a person: matches the world (hard hat in a plant, lab coat in a lab…). */
export type PersonRole = 'casual' | 'office' | 'tech' | 'worker' | 'lab';

export interface ExplainerObject {
  id: string;
  kind: ExplainerObjectKind;
  /** Center of its base on the floor (or, for wall and ceiling objects, its center). */
  position: Vec3;
  /** Width, height, depth. */
  size: Vec3;
  /** Degrees around the vertical axis. */
  rotation?: number;
  label: string;
  /** Look of the object (people: skin, hair and clothes; products: colors). */
  variant?: number;
  role?: PersonRole;
}

export type FloorKind = 'tiles' | 'wood' | 'concrete' | 'lab' | 'polished' | 'city' | 'stage';

export interface WorldLayout {
  /** Room bounds and wall height; open worlds have no walls. */
  room: { x0: number; x1: number; z0: number; z1: number; height: number };
  walls: boolean;
  floor: FloorKind;
  wallColor: string;
  /** Where the establishing shot looks and how much it fits (meters). */
  center: Vec3;
  radius: number;
  objects: ExplainerObject[];
}

/** Objects mounted on walls or ceilings: their position is their center. */
export const MOUNTED_KINDS: ReadonlySet<ExplainerObjectKind> = new Set(['nozzle', 'detector', 'strobe', 'panel', 'window', 'whiteboard', 'tv']);

type Extra = Partial<Pick<ExplainerObject, 'rotation' | 'variant' | 'role'>>;
const item = (id: string, kind: ExplainerObjectKind, position: Vec3, size: Vec3, label: string, extra: Extra = {}): ExplainerObject => ({ id, kind, position, size, label, ...extra });
const PERSON: Vec3 = [0.5, 1.72, 0.32];
const person = (n: number, position: Vec3, role: PersonRole, rotation = 0, variant = n) => item(`person-${n}`, 'person', position, PERSON, t('Persona {n}', { n }), { role, rotation, variant });

/** Fire safety on the ceiling of a room: nozzles on a pipe, smoke detectors, an alarm by the door. */
function fireSafety(room: WorldLayout['room'], nozzles: number[], detectors: number[], z: number, strobe?: Vec3): ExplainerObject[] {
  const objects: ExplainerObject[] = [];
  const pipeY = room.height - 0.45;
  nozzles.forEach((x, index) => objects.push(item(`nozzle-${index + 1}`, 'nozzle', [x, pipeY - 0.35, z], [0.18, 0.3, 0.18], t('Boquilla {n}', { n: index + 1 }))));
  detectors.forEach((x, index) => objects.push(item(`detector-${index + 1}`, 'detector', [x, room.height - 0.15, z], [0.32, 0.12, 0.32], t('Detector {n}', { n: index + 1 }))));
  if (strobe) {
    objects.push(item('strobe', 'strobe', strobe, [0.3, 0.3, 0.2], t('Alarma')));
  }
  return objects;
}

function datacenter(): WorldLayout {
  const room = { x0: -8, x1: 8, z0: -6, z1: 6, height: 4 };
  const objects: ExplainerObject[] = [];
  const columns = [-4.6, -3.7, -2.8, -1.9, -1.0, -0.1, 0.8, 1.7];
  columns.forEach((x, index) => objects.push(item(`rack-${index + 1}`, 'rack', [x, 0, -2.1], [0.8, 2.1, 1.1], t('Rack {n}', { n: index + 1 }))));
  columns.forEach((x, index) => objects.push(item(`rack-${columns.length + index + 1}`, 'rack', [x, 0, 1.7], [0.8, 2.1, 1.1], t('Rack {n}', { n: columns.length + index + 1 }), { rotation: 180 })));
  [-4.6, -3.8, -3.0].forEach((z, index) => objects.push(item(`cylinder-${index + 1}`, 'cylinder', [-7.2, 0, z], [0.62, 1.75, 0.62], t('Cilindro {n}', { n: index + 1 }))));
  objects.push(...fireSafety(room, [-3.6, -0.6, 2.4], [-2.1, 0.9], -0.2, [3.4, 2.9, room.z0 + 0.12]));
  objects.push(item('panel', 'panel', [5.6, 1.1, room.z0 + 0.15], [1, 1.2, 0.22], t('Panel de control')));
  objects.push(item('door', 'door', [3.4, 0, room.z0 + 0.06], [1.2, 2.3, 0.12], t('Salida de emergencia')));
  objects.push(person(1, [5.4, 0, -4.2], 'tech', 15, 1), person(2, [4.6, 0, 3.6], 'tech', -20, 4));
  return { room, walls: true, floor: 'tiles', wallColor: '#d9dfe8', center: [-0.4, 0.6, -0.2], radius: 8.2, objects };
}

function office(): WorldLayout {
  const room = { x0: -6, x1: 6, z0: -4.5, z1: 4.5, height: 3.2 };
  const objects: ExplainerObject[] = [];
  const desks: Vec3[] = [[-3.4, 0, -2.2], [-1.2, 0, -2.2], [-3.4, 0, 0.7], [-1.2, 0, 0.7]];
  desks.forEach((position, index) => {
    objects.push(item(`desk-${index + 1}`, 'desk', position, [1.6, 0.75, 0.8], t('Escritorio {n}', { n: index + 1 }), { variant: index }));
    objects.push(item(`chair-${index + 1}`, 'chair', [position[0], 0, position[2] + 0.75], [0.55, 1, 0.55], t('Silla {n}', { n: index + 1 }), { rotation: 180 }));
  });
  objects.push(item('whiteboard', 'whiteboard', [3.6, 1.55, room.z0 + 0.05], [2.2, 1.2, 0.06], t('Pizarra')));
  objects.push(item('table', 'table', [3.6, 0, -1.9], [2, 0.75, 1], t('Mesa de reuniones')));
  objects.push(item('window', 'window', [-2.3, 1.6, room.z0 + 0.05], [2.6, 1.3, 0.08], t('Ventana')));
  objects.push(item('shelf', 'shelf', [room.x0 + 0.3, 0, 1.4], [1.6, 1.9, 0.4], t('Estante'), { rotation: 90 }));
  objects.push(item('plant-1', 'plant', [5.3, 0, -3.9], [0.6, 1.3, 0.6], t('Planta {n}', { n: 1 })));
  objects.push(item('plant-2', 'plant', [-5.4, 0, 3.7], [0.6, 1.3, 0.6], t('Planta {n}', { n: 2 })));
  objects.push(item('rack-1', 'rack', [-5.3, 0, -3.8], [0.8, 2.1, 1.1], t('Rack {n}', { n: 1 })));
  objects.push(item('cylinder-1', 'cylinder', [-5.4, 0, -2.4], [0.62, 1.75, 0.62], t('Cilindro {n}', { n: 1 })));
  objects.push(...fireSafety(room, [-2.4, 1.2], [-2.3, 1.6], -0.8, [1, 2.55, room.z0 + 0.12]));
  objects.push(item('door', 'door', [1, 0, room.z0 + 0.06], [1.2, 2.3, 0.12], t('Puerta')));
  objects.push(person(1, [-2.3, 0, -0.8], 'office', 10, 1), person(2, [2.3, 0, -3.3], 'office', 25, 2), person(3, [1.4, 0, 2.6], 'office', -15, 3));
  return { room, walls: true, floor: 'wood', wallColor: '#ece6dc', center: [0, 0.6, -0.2], radius: 6.7, objects };
}

function factory(): WorldLayout {
  const room = { x0: -9, x1: 9, z0: -7, z1: 7, height: 5 };
  const objects: ExplainerObject[] = [];
  objects.push(item('machine-1', 'machine', [-7, 0, 0], [2, 2.2, 2], t('Máquina {n}', { n: 1 })));
  objects.push(item('conveyor', 'conveyor', [-2, 0, 0], [8, 0.9, 1], t('Cinta transportadora')));
  objects.push(item('machine-2', 'machine', [3.4, 0, 0], [2.2, 2.4, 2.2], t('Máquina {n}', { n: 2 }), { variant: 1 }));
  objects.push(item('robot', 'robot', [-1.6, 0, -1.5], [0.8, 1.9, 0.8], t('Brazo robótico')));
  objects.push(item('shelf-1', 'shelf', [-4.4, 0, room.z0 + 0.7], [3.6, 3, 1.1], t('Estante {n}', { n: 1 }), { variant: 1 }));
  objects.push(item('shelf-2', 'shelf', [0.2, 0, room.z0 + 0.7], [3.6, 3, 1.1], t('Estante {n}', { n: 2 }), { variant: 1 }));
  objects.push(item('tank-1', 'tank', [7, 0, -5], [1.6, 3.6, 1.6], t('Estanque {n}', { n: 1 })));
  objects.push(item('tank-2', 'tank', [7, 0, -2.6], [1.6, 3.6, 1.6], t('Estanque {n}', { n: 2 })));
  objects.push(item('box-1', 'box', [-5.6, 0, 4.2], [1.4, 1.2, 1.2], t('Pallet {n}', { n: 1 })));
  objects.push(item('box-2', 'box', [-3.8, 0, 4.6], [1.4, 1.2, 1.2], t('Pallet {n}', { n: 2 })));
  objects.push(item('panel', 'panel', [4.4, 1.3, room.z0 + 0.15], [1, 1.2, 0.22], t('Panel de control')));
  objects.push(item('cylinder-1', 'cylinder', [room.x0 + 0.7, 0, -5.6], [0.62, 1.75, 0.62], t('Cilindro {n}', { n: 1 })));
  objects.push(...fireSafety(room, [-5, -1, 3], [-3, 1.5], 0, [2.6, 3.2, room.z0 + 0.12]));
  objects.push(item('door', 'door', [2.6, 0, room.z0 + 0.06], [1.2, 2.3, 0.12], t('Salida de emergencia')));
  objects.push(person(1, [3.6, 0, 2], 'worker', -10, 1), person(2, [-3.4, 0, 2], 'worker', 20, 2));
  return { room, walls: true, floor: 'concrete', wallColor: '#cfd5dc', center: [0, 0.9, -0.4], radius: 10.2, objects };
}

function lab(): WorldLayout {
  const room = { x0: -6, x1: 6, z0: -4.5, z1: 4.5, height: 3.2 };
  const objects: ExplainerObject[] = [];
  objects.push(item('bench-1', 'bench', [-2.4, 0, -1.8], [3.2, 0.95, 1.1], t('Mesón {n}', { n: 1 })));
  objects.push(item('bench-2', 'bench', [-2.4, 0, 1.3], [3.2, 0.95, 1.1], t('Mesón {n}', { n: 2 })));
  [-3.4, -2.6, -1.8].forEach((x, index) => objects.push(item(`flask-${index + 1}`, 'flask', [x, 0.95, -1.75], [0.24, 0.34, 0.24], t('Matraz {n}', { n: index + 1 }), { variant: index })));
  objects.push(item('microscope', 'microscope', [-1.4, 0.95, 1.3], [0.36, 0.5, 0.36], t('Microscopio')));
  objects.push(item('hood', 'hood', [3.6, 0, room.z0 + 0.55], [1.9, 2.4, 1], t('Campana de extracción')));
  objects.push(item('shelf', 'shelf', [room.x0 + 0.3, 0, 1.4], [1.6, 1.9, 0.4], t('Estante'), { rotation: 90, variant: 2 }));
  objects.push(item('window', 'window', [-2.4, 1.6, room.z0 + 0.05], [2.6, 1.2, 0.08], t('Ventana')));
  objects.push(item('plant-1', 'plant', [5.3, 0, 3.6], [0.6, 1.3, 0.6], t('Planta {n}', { n: 1 })));
  objects.push(...fireSafety(room, [-2.4, 1.6], [-2.4, 1.6], -0.2, [1, 2.55, room.z0 + 0.12]));
  objects.push(item('door', 'door', [1, 0, room.z0 + 0.06], [1.2, 2.3, 0.12], t('Puerta')));
  objects.push(person(1, [-2.4, 0, -2.75], 'lab', 0, 2), person(2, [1.2, 0, 0.4], 'lab', -20, 3));
  return { room, walls: true, floor: 'lab', wallColor: '#e6edf2', center: [0, 0.6, -0.2], radius: 6.7, objects };
}

function home(): WorldLayout {
  const room = { x0: -6, x1: 6, z0: -4.5, z1: 4.5, height: 3 };
  const objects: ExplainerObject[] = [];
  objects.push(item('sofa', 'sofa', [-2.6, 0, room.z0 + 0.6], [2.4, 0.9, 1], t('Sofá')));
  objects.push(item('table', 'table', [-2.6, 0, -1.9], [1.3, 0.45, 0.7], t('Mesa de centro'), { variant: 1 }));
  objects.push(item('tv', 'tv', [room.x0 + 0.08, 1.4, -1.6], [1.7, 1, 0.08], t('Televisor'), { rotation: 90 }));
  objects.push(item('kitchen', 'kitchen', [3.2, 0, room.z0 + 0.4], [3.2, 0.95, 0.7], t('Cocina')));
  objects.push(item('table-2', 'table', [3.2, 0, 0.8], [1.6, 0.75, 0.9], t('Comedor'), { variant: 2 }));
  objects.push(item('lamp', 'lamp', [-5.2, 0, -3.7], [0.5, 1.7, 0.5], t('Lámpara')));
  objects.push(item('plant-1', 'plant', [5.2, 0, 3.5], [0.6, 1.3, 0.6], t('Planta {n}', { n: 1 })));
  objects.push(item('window', 'window', [0.4, 1.5, room.z0 + 0.05], [1.8, 1.2, 0.08], t('Ventana')));
  objects.push(...fireSafety(room, [], [-0.8], -0.6));
  objects.push(item('door', 'door', [room.x0 + 0.06, 0, 2.2], [1.2, 2.3, 0.12], t('Puerta'), { rotation: 90 }));
  objects.push(person(1, [1.2, 0, 1.8], 'casual', -25, 1), person(2, [-1.2, 0, -0.6], 'casual', 20, 2));
  return { room, walls: true, floor: 'wood', wallColor: '#efe3d3', center: [0, 0.6, -0.2], radius: 6.6, objects };
}

function store(): WorldLayout {
  const room = { x0: -7, x1: 7, z0: -5, z1: 5, height: 3.4 };
  const objects: ExplainerObject[] = [];
  [-2.4, 0.4, 3.0].forEach((z, index) => objects.push(item(`shelf-${index + 1}`, 'shelf', [-3.8, 0, z], [3.4, 1.8, 0.9], t('Góndola {n}', { n: index + 1 }), { variant: 3 + index })));
  objects.push(item('fridge', 'fridge', [2.6, 0, room.z0 + 0.45], [3, 2.1, 0.8], t('Refrigerador')));
  objects.push(item('counter', 'counter', [3.4, 0, 1.4], [2.2, 1, 0.8], t('Caja')));
  objects.push(item('cart', 'cart', [1.4, 0, 3.2], [0.6, 1, 1], t('Carro'), { rotation: -30 }));
  objects.push(item('window', 'window', [-3.4, 1.7, room.z0 + 0.05], [3.4, 1.1, 0.08], t('Ventana')));
  objects.push(...fireSafety(room, [-3.8, 1.2], [-3.8, 1.2], -1, [5.8, 2.75, room.z0 + 0.12]));
  objects.push(item('door', 'door', [5.8, 0, room.z0 + 0.06], [1.2, 2.3, 0.12], t('Entrada')));
  objects.push(person(1, [3.4, 0, 0.5], 'casual', 0, 4), person(2, [1.6, 0, 2.2], 'casual', -30, 5));
  return { room, walls: true, floor: 'polished', wallColor: '#f1ebe1', center: [0, 0.6, 0], radius: 7.6, objects };
}

function city(): WorldLayout {
  const room = { x0: -12, x1: 12, z0: -10, z1: 10, height: 0 };
  const objects: ExplainerObject[] = [];
  const towers: Array<[number, number, number]> = [[-8, 6.5, 0], [-3.6, 9, 1], [1.6, 5.5, 2], [6.4, 10, 3]];
  towers.forEach(([x, h, variant], index) => objects.push(item(`building-${index + 1}`, 'building', [x, 0, -6.2], [3.2, h, 3.2], t('Edificio {n}', { n: index + 1 }), { variant })));
  [-8, -3.6, 3.4].forEach((x, index) => objects.push(item(`house-${index + 1}`, 'house', [x, 0, 5.2], [3, 2.8, 3], t('Casa {n}', { n: index + 1 }), { variant: index })));
  objects.push(item('solar', 'solar', [7.6, 0, 5.4], [3, 1, 2], t('Paneles solares')));
  objects.push(item('turbine-1', 'turbine', [10.4, 0, -1.6], [1, 7, 1], t('Aerogenerador {n}', { n: 1 })));
  objects.push(item('turbine-2', 'turbine', [10.8, 0, 2.6], [1, 7, 1], t('Aerogenerador {n}', { n: 2 })));
  const trees: Vec3[] = [[-10.4, 0, -2.4], [-5.8, 0, -2.6], [-0.4, 0, -2.6], [4.2, 0, -2.4], [-10.6, 0, 3.4], [-5.8, 0, 7.6], [0.6, 0, 7.8], [6, 0, 8.2]];
  trees.forEach((position, index) => objects.push(item(`tree-${index + 1}`, 'tree', position, [1.4, 2.6, 1.4], t('Árbol {n}', { n: index + 1 }), { variant: index })));
  [0, 1, 2].forEach((index) => objects.push(item(`car-${index + 1}`, 'car', [-10 + index * 7, 0, 0.6], [1.9, 1.3, 1], t('Auto {n}', { n: index + 1 }), { rotation: 90, variant: index })));
  objects.push(person(1, [-1.6, 0, 2.4], 'casual', 70, 1), person(2, [2.6, 0, -1.6], 'office', -100, 2));
  return { room, walls: false, floor: 'city', wallColor: '#ffffff', center: [0, 1.6, 0], radius: 12, objects };
}

/** Prop slots of the neutral stage: the pedestal in the middle, then around it. */
export const STAGE_SLOTS: Vec3[] = [[0, 0.8, 0], [-2.3, 0, -0.9], [2.3, 0, -0.9], [-1.2, 0, -2.6], [1.3, 0, -2.6]];
export const STAGE_PEDESTAL = { radius: 0.9, height: 0.8 };

function stage(): WorldLayout {
  const room = { x0: -7, x1: 7, z0: -6, z1: 6, height: 0 };
  const props: Array<[string, ExplainerObjectKind, Vec3, string]> = [
    ['chart', 'chart', [1.6, 1.3, 0.8], t('Gráfico')],
    ['coins', 'coins', [1, 0.8, 1], t('Monedas')],
    ['phone', 'phone', [0.7, 1.4, 0.4], t('Teléfono')],
    ['globe', 'globe', [1.3, 1.5, 1.3], t('Globo terráqueo')],
    ['battery', 'battery', [0.8, 1.5, 0.8], t('Batería')],
    ['laptop', 'laptop', [1.4, 0.9, 1], t('Computador')],
    ['bulb', 'bulb', [0.8, 1.4, 0.8], t('Ampolleta')],
    ['gear', 'gear', [1.4, 1.4, 0.4], t('Engranaje')],
    ['shield', 'shield', [1.1, 1.4, 0.3], t('Escudo')],
    ['rocket', 'rocket', [0.8, 2, 0.8], t('Cohete')],
  ];
  const objects = props.map(([id, kind, size, label]) => item(id, kind, STAGE_SLOTS[0], size, label));
  objects.push(person(1, [-1.9, 0, 0.9], 'office', 35, 1), person(2, [2, 0, 0.6], 'casual', -40, 2));
  return { room, walls: false, floor: 'stage', wallColor: '#ffffff', center: [0, 1, -0.5], radius: 3.1, objects };
}

const WORLD_LAYOUTS: Record<ExplainerWorld, () => WorldLayout> = { datacenter, office, factory, lab, home, store, city, stage };

export const EXPLAINER_WORLDS: Array<{ value: ExplainerWorld; label: string; use: string }> = [
  { value: 'datacenter', label: t('Sala de servidores'), use: 'servers, data, cloud, IT, fire suppression of IT rooms' },
  { value: 'office', label: t('Oficina'), use: 'work, teams, software, business, office safety' },
  { value: 'factory', label: t('Fábrica'), use: 'industry, production, logistics, machines, workplace safety' },
  { value: 'lab', label: t('Laboratorio'), use: 'science, health, chemistry, research' },
  { value: 'home', label: t('Casa'), use: 'everyday life, family, home safety, cooking, energy at home' },
  { value: 'store', label: t('Tienda'), use: 'retail, sales, customers, e-commerce, prices' },
  { value: 'city', label: t('Ciudad'), use: 'cities, transport, energy, environment, real estate' },
  { value: 'stage', label: t('Escenario'), use: 'any idea with a few props on a pedestal: money, data, phones, energy, ideas, security, launches' },
];

const layouts = new Map<ExplainerWorld, WorldLayout>();

/** The layout of a world (built once). Unknown worlds fall back to the data center. */
export function worldLayout(world: ExplainerWorld): WorldLayout {
  const key = WORLD_LAYOUTS[world] ? world : 'datacenter';
  let layout = layouts.get(key);
  if (!layout) {
    layout = WORLD_LAYOUTS[key]();
    layouts.set(key, layout);
  }
  return layout;
}
