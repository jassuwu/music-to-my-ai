import { bassoon, clarinet, flute, horn, oboe, trombone, trumpet, tuba } from "./blown";
import type { Kit, Rig } from "./kit";
import { bassGuitar, guitar, kalimba, piano, sitar } from "./plucked";
import { strung } from "./strings";
import { cymbal, glock, harp, timpani } from "./struck";

export const INSTRUMENTS: Record<string, (kit: Kit) => Rig> = {
  violins: (k) => strung("violins", k), violas: (k) => strung("violas", k), celli: (k) => strung("celli", k), basses: (k) => strung("basses", k),
  flute, oboe, clarinet, bassoon, horn, trumpet, trombone, tuba, harp, timpani, cymbal, glock,
  kalimba, piano, "acoustic-guitar": guitar, bass: bassGuitar, sitar,
};
