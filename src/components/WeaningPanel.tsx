// src/components/WeaningPanel.tsx
//
//  La pantalla del destete. Tres momentos, uno por vez, porque asi es como se
//  decide al lado de la cama:
//
//    - La valoracion, con cada condicion y el valor que se midio. Un criterio
//      que no se cumple dice por que, y eso es lo que el alumno va a corregir.
//    - La prueba corriendo, con los numeros que se miran: el indice de
//      respiracion rapida y superficial primero, porque es el que decide, y
//      despues la frecuencia, el volumen, la presion de oclusion y la fuerza.
//    - El resultado, y la decision de extubar o volver.
//
//  Los numeros se muestran crudos, con su unidad y su umbral al lado. No hay
//  semaforo que diga "listo para extubar": leer esos numeros y decidir es
//  justamente lo que el alumno viene a practicar.

import React from 'react';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { usePatientStore } from '../store/usePatientStore';
import { WeaningEngine } from '../core/WeaningEngine';

const MONO = 'font-mono tabular-nums';

/** Un numero con su unidad y, debajo, contra que se compara. */
function Metric({ label, value, unit, note, alarm }: {
  label: string; value: string; unit?: string; note?: string; alarm?: boolean;
}) {
  return (
    <div className="rounded border border-white/10 bg-black/30 px-2 py-1.5">
      <div className="text-[9px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`${MONO} text-lg leading-tight ${alarm ? 'text-red-400' : 'text-slate-100'}`}>
        {value}
        {unit && <span className="text-[10px] text-slate-500 ml-1">{unit}</span>}
      </div>
      {note && <div className="text-[9px] text-slate-500 leading-tight mt-0.5">{note}</div>}
    </div>
  );
}

export const WeaningPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  useEscapeToClose(true, onClose);
  const weaning = usePatientStore(s => s.weaning);
  const ventilated = usePatientStore(s => s.isVentilatorConnected);
  const engine = WeaningEngine.getInstance();

  const { phase, criteria, metrics, failureReason, sbtElapsedS, sbtMode } = weaning;
  const faltan = criteria.filter(c => !c.met);
  const minutos = Math.floor(sbtElapsedS / 60);

  return (
    <div className="fixed inset-x-0 bottom-0 top-10 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-5xl max-h-full overflow-y-auto rounded-lg border border-cyan-500/40 bg-[#0b1118] p-4">

        <div className="flex items-start justify-between mb-3">
          <div>
            <div className="text-sm font-black text-cyan-300">DESTETE DE LA VENTILACIÓN</div>
            <div className="text-[10px] text-slate-500">
              Valorar, probar 30 minutos y decidir
            </div>
          </div>
          <button type="button" onClick={onClose}
            className="text-slate-500 hover:text-slate-300 text-lg leading-none px-2">✕</button>
        </div>

        {!ventilated && (
          <div className="rounded border border-white/10 bg-black/30 p-3 text-xs text-slate-400">
            El paciente no está en ventilación mecánica.
          </div>
        )}

        {/* ── Valoración ──────────────────────────────────────────────────── */}
        {ventilated && criteria.length > 0 && phase !== 'extubado' && (
          <div className="mb-3">
            <div className="text-[10px] uppercase tracking-wide text-slate-500 mb-1.5">
              Condiciones para probar
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-1">
              {criteria.map(c => (
                <div key={c.id}
                  className={`flex items-center justify-between rounded px-2 py-1 text-xs border ${
                    c.met ? 'border-white/5 bg-black/20' : 'border-amber-500/40 bg-amber-500/10'}`}>
                  <span className={c.met ? 'text-slate-400' : 'text-amber-300'}>
                    {c.met ? '✓' : '○'} {c.label}
                  </span>
                  <span className={`${MONO} text-[11px] ${c.met ? 'text-slate-500' : 'text-amber-200'}`}>
                    {c.value}
                  </span>
                </div>
              ))}
            </div>
            {phase === 'no_apto' && (
              <div className="mt-2 text-[11px] text-amber-300 leading-snug">
                {faltan.length === 1
                  ? `Falta una condición: ${faltan[0].label}.`
                  : `Faltan ${faltan.length} condiciones para probar.`}
              </div>
            )}
          </div>
        )}

        {/* ── Prueba ──────────────────────────────────────────────────────── */}
        {(phase === 'prueba_en_curso' || phase === 'prueba_superada' || phase === 'prueba_fallida')
          && metrics && (
          <div className="mb-3">
            <div className="flex items-center justify-between mb-1.5">
              <div className="text-[10px] uppercase tracking-wide text-slate-500">
                Prueba de ventilación espontánea
                {sbtMode === 'tubo_en_t' ? ' · tubo en T' : ' · presión de soporte'}
              </div>
              <div className={`${MONO} text-[11px] text-slate-400`}>{minutos} / 30 min</div>
            </div>

            <div className="grid grid-cols-3 xl:grid-cols-6 gap-1.5">
              <Metric label="Índice f/Vt" value={metrics.rsbi.toFixed(0)}
                note="Falla sobre 105" alarm={metrics.rsbi > 105} />
              <Metric label="Frecuencia" value={metrics.spontaneousRR.toFixed(0)} unit="/min"
                note="Falla sobre 35" alarm={metrics.spontaneousRR > 35} />
              <Metric label="Volumen corriente" value={metrics.vtMl.toFixed(0)} unit="mL"
                note="Espontáneo" />
              <Metric label="P0.1" value={metrics.p01.toFixed(1)} unit="cmH₂O"
                note="Esfuerzo excesivo sobre 6" alarm={metrics.p01 > 6} />
              <Metric label="Fuerza inspiratoria" value={metrics.mip.toFixed(0)} unit="cmH₂O"
                note="Débil sobre −20" alarm={metrics.mip > -20} />
              <Metric label="Saturación" value={metrics.spo2.toFixed(0)} unit="%"
                alarm={metrics.spo2 < 90} />
            </div>

            <div className="mt-1.5 flex gap-3 text-[10px]">
              <span className={metrics.accessoryMuscles ? 'text-amber-300' : 'text-slate-600'}>
                {metrics.accessoryMuscles ? '● Usa músculos accesorios' : '○ Sin tiraje'}
              </span>
              <span className={metrics.diaphoresis ? 'text-amber-300' : 'text-slate-600'}>
                {metrics.diaphoresis ? '● Sudoroso' : '○ Sin sudoración'}
              </span>
              <span className={`${MONO} text-slate-500`}>
                FC {metrics.heartRate.toFixed(0)}
              </span>
            </div>
          </div>
        )}

        {/* ── Resultado ───────────────────────────────────────────────────── */}
        {phase === 'prueba_superada' && (
          <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300 mb-3">
            Toleró los 30 minutos.
          </div>
        )}
        {(phase === 'prueba_fallida' || phase === 'reintubado') && failureReason && (
          <div className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300 mb-3">
            {phase === 'reintubado' ? 'Hubo que volver a intubarlo. ' : ''}{failureReason}.
          </div>
        )}
        {phase === 'extubado' && (
          <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300 mb-3">
            Extubado y sosteniendo.
          </div>
        )}

        {/* ── Botones ─────────────────────────────────────────────────────── */}
        <div className="flex flex-wrap gap-2">
          {ventilated && (phase === 'sin_iniciar' || phase === 'no_apto') && (
            <>
              <button type="button"
                onClick={() => engine.progressWeaning()}
                className="px-3 py-1.5 rounded border border-cyan-500/50 bg-black/40 text-cyan-300 text-[11px] font-bold">
                VALORAR DE NUEVO
              </button>
              <button type="button"
                onClick={() => engine.startSBT('presion_soporte')}
                className="px-3 py-1.5 rounded border border-cyan-500/50 bg-cyan-500/15 text-cyan-200 text-[11px] font-bold">
                PRUEBA CON PRESIÓN DE SOPORTE
              </button>
              <button type="button"
                onClick={() => engine.startSBT('tubo_en_t')}
                className="px-3 py-1.5 rounded border border-cyan-500/50 bg-black/40 text-cyan-300 text-[11px] font-bold">
                PRUEBA CON TUBO EN T
              </button>
            </>
          )}

          {phase === 'prueba_en_curso' && (
            <button type="button" onClick={() => engine.stopSBT()}
              className="px-3 py-1.5 rounded border border-amber-500/50 bg-black/40 text-amber-300 text-[11px] font-bold">
              SUSPENDER LA PRUEBA
            </button>
          )}

          {(phase === 'prueba_superada' || phase === 'prueba_fallida') && (
            <>
              <button type="button" onClick={() => engine.extubate()}
                className="px-3 py-1.5 rounded border border-emerald-500/50 bg-emerald-500/15 text-emerald-200 text-[11px] font-bold">
                EXTUBAR
              </button>
              <button type="button" onClick={() => engine.restart()}
                className="px-3 py-1.5 rounded border border-white/15 bg-black/40 text-slate-300 text-[11px] font-bold">
                VOLVER AL RESPIRADOR
              </button>
            </>
          )}

          {phase === 'reintubado' && (
            <button type="button" onClick={() => engine.restart()}
              className="px-3 py-1.5 rounded border border-white/15 bg-black/40 text-slate-300 text-[11px] font-bold">
              EMPEZAR DE NUEVO
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
