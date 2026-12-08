// Every distinct object in the scene, once. Shared by the grid (no three.js) and the 3D viewer.
// Deduplicated by what the object is (generator/model piece + material), not by where or how often it is placed.
const PH = 'Poly Haven';
export const CATEGORIES = ['Trees', 'Plants', 'Foliage', 'Rocks', 'Wood', 'Ground cover', 'Effects'];

const rocks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((n) => {
  const set = n <= 6 ? 'rock_moss_set_01' : 'rock_moss_set_02';
  const piece = `${set}_rock${String(n).padStart(2, '0')}`;
  return { id: `rock-${n}`, name: `Mossy boulder ${String(n).padStart(2, '0')}`, cat: 'Rocks', src: `${PH} · ${set}`, info: 'Photoscanned boulder. In the scene each one is bedded into the soil or the riverbed, with moss on its upper faces.', piece };
});

export const OBJECTS = [
  { id: 'hero-old-beech', name: 'Old beech', cat: 'Trees', src: 'Procedural · trees.js', info: 'The hand-shaped tree at the end of the trail: a flared, rooty trunk that forks into arching leaders, every twig carrying real leaves.' },
  { id: 'hero-tall-beech', name: 'Tall beech', cat: 'Trees', src: 'Procedural · trees.js', info: 'The tall, straight hero tree over the pool, with low limbs reaching out over the water.' },
  { id: 'beech', name: 'Beech', cat: 'Trees', src: 'Procedural · trees.js', info: 'The common forest tree: a clean bole and a crown of scaffold limbs dressed with twig-spray cards.' },
  { id: 'forked-beech', name: 'Forked old beech', cat: 'Trees', src: 'Procedural · trees.js', info: 'A heavy old tree whose crown splits into co-dominant leaders.' },
  { id: 'young-beech', name: 'Young beech', cat: 'Trees', src: 'Procedural · trees.js', info: 'A slender, leaning pole with a low crown.' },
  { id: 'dark-tree', name: 'Compound-leaf tree', cat: 'Trees', src: 'Procedural · trees.js', info: 'The second, darker species, about a quarter of the stand, with feathery compound leaves.' },
  { id: 'snag', name: 'Dead snag', cat: 'Trees', src: 'Procedural · trees.js', info: 'A standing dead trunk: bark gone, silver-grey wood, broken stubs of limbs.' },
  { id: 'sapling', name: 'Beech sapling', cat: 'Trees', src: 'Procedural · trees.js', info: 'An understory sapling: a thin whippy stem with flat, layered leaves.' },
  { id: 'shrub', name: 'Understory shrub', cat: 'Trees', src: 'Procedural · trees.js', info: 'Several arching stems from one stool, densely leafed.' },

  { id: 'fern-lush', name: 'Fern', cat: 'Plants', src: `${PH} · fern_02`, info: 'The lush fern variant, planted beside the trail and at the landing.', piece: 'fern_02_b' },
  { id: 'fern-light', name: 'Light fern', cat: 'Plants', src: `${PH} · fern_02`, info: 'The lighter fern variant used in the beds around boulders and along the banks.', piece: 'fern_02_a' },
  { id: 'grass-tall', name: 'Grass clump', cat: 'Plants', src: `${PH} · grass_medium_01`, info: 'Tall grass and sedge along the banks and the trail; at the water it bows out over the stream.', piece: 'grass_medium_01_tall_a_LOD0' },
  { id: 'grass-tiny', name: 'Grass tuft', cat: 'Plants', src: `${PH} · grass_medium_01`, info: 'Tiny tufts scattered thickly so the mossy ground is never bare.', piece: 'grass_medium_01_tiny_d_LOD0' },
  { id: 'celandine', name: 'Celandine', cat: 'Plants', src: `${PH} · celandine_01`, info: 'Low glossy leaves and yellow flowers in damp, mossy patches.', piece: 'celandine_01_e_LOD0' },

  { id: 'beech-leaf', name: 'Beech leaf', cat: 'Foliage', src: 'Procedural · foliage.js', info: 'A single leaf as real geometry, folded along the midrib, as grown on the hero trees and near saplings.' },
  { id: 'spray', name: 'Beech twig spray', cat: 'Foliage', src: 'Procedural · foliage.js', info: 'An alpha-cut card of a whole leafy twig; the forest crowns are built from these.' },
  { id: 'spray2', name: 'Compound-leaf spray', cat: 'Foliage', src: 'Procedural · foliage.js', info: 'The twig-spray card of the second species.' },
  { id: 'bough', name: 'Beech bough', cat: 'Foliage', src: 'Procedural · foliage.js', info: 'A large card of a whole leafy bough that fills out crowns and the distant trees.' },
  { id: 'bough2', name: 'Compound-leaf bough', cat: 'Foliage', src: 'Procedural · foliage.js', info: 'The bough card of the second species.' },

  ...rocks,
  { id: 'cobble', name: 'River cobble', cat: 'Rocks', src: 'Procedural · rocks.js', info: 'Noise-shaped cobbles and pebbles along the waterline, on the gravel bars and trodden into the trail.' },

  { id: 'trunk', name: 'Fallen trunk', cat: 'Wood', src: `${PH} · dead_tree_trunk`, info: 'The fallen trunk lying from the bank into the riffle.' },
  { id: 'stump', name: 'Tree stump', cat: 'Wood', src: `${PH} · tree_stump_01`, info: 'An old stump beside the trail.' },
  { id: 'branch', name: 'Fallen branch', cat: 'Wood', src: `${PH} · dry_branches_medium_01`, info: 'Dry fallen sticks scattered over the forest floor.', piece: 'dry_branches_medium_01_a' },

  { id: 'dead-leaf', name: 'Fallen leaf', cat: 'Ground cover', src: 'Procedural · foliage.js', info: 'A weathered beech leaf. Tens of thousands carpet the ground; a few more drift down from the canopy and ride the current.' },

  { id: 'motes', name: 'Light motes', cat: 'Effects', src: 'Procedural · atmosphere.js', info: 'Specks of dust and pollen drifting in the shafts of light.' },
];
