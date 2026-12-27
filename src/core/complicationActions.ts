// complicationActions.ts
//
// Lo que se puede hacer ante el aviso de una complicacion, en un solo lugar
// para que el panel no tenga que saber de cultivos ni de dispositivos.
//
// Son las salidas de una guardia real: pedir los cultivos que corresponden al
// foco, sacar el dispositivo que la causo, proteger el estomago, o tomar nota
// y seguir. Cambiar el esquema antibiotico no esta aca: eso se elige contra un
// germen, en el panel de infectologia, que tiene el antibiograma.

import { usePatientStore } from '../store/usePatientStore';
import { useMicrobiologyStore } from '../store/useMicrobiologyStore';
import { useComplicationsStore, COMPLICATION_CATALOG } from '../store/useComplicationsStore';
import { useTimeStore } from '../store/useTimeStore';
import { PharmacologyEngine } from './PharmacologyEngine';
import type { ComplicationId } from '../store/useComplicationsStore';
import type { CultureSiteType } from '../store/useMicrobiologyStore';

/** Dosis habitual de pantoprazol intravenoso en profilaxis de ulcera de estres. */
export const PANTOPRAZOLE_DOSE_MG = 40;
const PANTOPRAZOLE_INFUSION_S = 15 * 60;

function now(): number {
  return useTimeStore.getState().simulatedElapsed;
}

function cerrarAviso(id: ComplicationId, nota: string): void {
  const store = useComplicationsStore.getState();
  store.patchComplication(id, { acknowledged: true });
  store.logEvent(id, now(), nota);
  if (store.alert?.id === id) store.clearAlert();
}

/** Los cultivos que corresponden al foco sospechado. */
export function pedirCultivosDe(id: ComplicationId): CultureSiteType[] {
  const micro = useMicrobiologyStore.getState();
  const t = now();
  const sitios = COMPLICATION_CATALOG[id].cultureSites;
  sitios.forEach(s => micro.orderCulture(s, t));
  cerrarAviso(id, 'Se piden los cultivos del foco');
  return [...sitios];
}

/** Retira el dispositivo que causo la complicacion. En el cateter, ademas,
 *  recien al retirarlo se puede cultivar la punta. */
export function retirarDispositivoDe(id: ComplicationId): void {
  const pat = usePatientStore.getState();
  const spec = COMPLICATION_CATALOG[id];

  if (spec.device === 'cvc') {
    const micro = useMicrobiologyStore.getState();
    if (pat.procedures.centralLine) {
      pat.setProcedure('centralLine', false);
      micro.orderCulture('tip_cvc', now());
    }
    if (pat.procedures.piccCatheter) {
      pat.setProcedure('piccCatheter', false);
      micro.orderCulture('tip_picc', now());
    }
    cerrarAviso(id, 'Se retira el catéter y se cultiva la punta');
    return;
  }

  if (spec.device === 'sonda_vesical') {
    pat.setProcedure('urinaryCatheter', false);
    cerrarAviso(id, 'Se retira la sonda vesical');
    return;
  }

  cerrarAviso(id, 'Sin dispositivo que retirar');
}

/** Pantoprazol 40 mg intravenoso. */
export function protegerEstomago(id: ComplicationId): void {
  PharmacologyEngine.getInstance().queueSlowBolus(
    'pantoprazole', PANTOPRAZOLE_DOSE_MG, PANTOPRAZOLE_INFUSION_S, 'iv');
  cerrarAviso(id, 'Se indica protección gástrica');
}

/** Vancomicina 125 mg por via oral, que es la primera linea de la colitis por
 *  C. difficile. La intravenosa no sirve: no llega a la luz del colon. Suspender
 *  el antibiotico que la desencadeno no se resuelve con un boton, porque hay que
 *  mirar si la indicacion original se sostiene: eso se hace en el panel de
 *  infectologia. */
export function darVancomicinaOral(id: ComplicationId): void {
  useMicrobiologyStore.getState().startAntibiotic('vancomycin_oral', now());
  cerrarAviso(id, 'Se indica vancomicina oral');
}

/** El alumno lo vio y decide seguir. Ignorar tambien es una decision, y queda
 *  registrada. */
export function tomarNotaDe(id: ComplicationId): void {
  cerrarAviso(id, 'Visto, se decide seguir observando');
}
