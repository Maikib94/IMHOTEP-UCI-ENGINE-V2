// feverActions.ts
//
// Lo que se puede hacer ante un pico febril, en un solo lugar para que el
// panel no tenga que saber de cultivos ni de farmacocinetica.
//
// Las cuatro salidas son las de una guardia real: no hacer nada porque ya se
// sabe de donde viene la fiebre, sacar cultivos, bajarla, o cambiar el
// antibiotico. Las cuatro quedan registradas en el aviso, la de no hacer nada
// incluida: ignorar un pico es una decision, y a veces es la correcta.

import { usePatientStore }        from '../store/usePatientStore';
import { useMicrobiologyStore }   from '../store/useMicrobiologyStore';
import { useTimeStore }           from '../store/useTimeStore';
import { PharmacologyEngine }     from './PharmacologyEngine';
import type { CultureSiteType }   from '../store/useMicrobiologyStore';

/** Dosis habitual de paracetamol intravenoso en el adulto. */
export const PARACETAMOL_DOSE_MG = 1000;
/** Pasa en quince minutos, como la perfusion real. */
const PARACETAMOL_INFUSION_S = 15 * 60;

function now(): number {
  return useTimeStore.getState().simulatedElapsed;
}

/** El paciente ya tiene explicacion para esta fiebre: se deja constancia y
 *  se sigue. */
export function ignorarPicoFebril(alertId: string): void {
  usePatientStore.getState().resolveFeverAlert(alertId, 'ignorar', now());
}

/** Panculltivo ante fiebre nueva: dos hemocultivos de sitios distintos, orina
 *  y, si esta intubado, aspirado traqueal. Es el barrido que se pide de rutina
 *  ante un pico sin foco; lo que falte se agrega desde el panel de
 *  microbiologia, que tiene el catalogo entero. */
export function sacarCultivos(alertId: string): CultureSiteType[] {
  const pat   = usePatientStore.getState();
  const micro = useMicrobiologyStore.getState();
  const t     = now();

  const sitios: CultureSiteType[] = ['blood_peripheral_1', 'blood_peripheral_2'];
  sitios.push(pat.procedures?.urinaryCatheter ? 'urine_catheter' : 'urine_midstream');
  if (pat.isVentilatorConnected) sitios.push('tracheal_secretion');

  sitios.forEach(s => micro.orderCulture(s, t));
  pat.resolveFeverAlert(alertId, 'cultivos', t);
  return sitios;
}

/** Paracetamol 1 g intravenoso. Baja alrededor de un grado y el efecto dura de
 *  cuatro a seis horas, pero solo sobre la fiebre: no enfria a quien no la
 *  tiene, y una fiebre central apenas le responde. Lo pondera ThermoEngine. */
export function darAntipiretico(alertId: string): void {
  PharmacologyEngine.getInstance().queueSlowBolus(
    'paracetamol_iv', PARACETAMOL_DOSE_MG, PARACETAMOL_INFUSION_S, 'iv');
  usePatientStore.getState().resolveFeverAlert(alertId, 'antipiretico', now());
}

/** Cambiar el esquema antibiotico no se resuelve con un boton: hay que elegir
 *  contra que. Esto solo deja registrada la decision; el cambio se hace en el
 *  panel de infectologia, que es donde estan el antibiograma y el espectro. */
export function marcarRotacionAntibiotica(alertId: string): void {
  usePatientStore.getState().resolveFeverAlert(alertId, 'rotar_atb', now());
}
