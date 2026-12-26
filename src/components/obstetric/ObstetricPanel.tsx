// src/components/obstetric/ObstetricPanel.tsx
//
// Panel obstétrico.
//
// Tiene una pieza central y es la ventana terapéutica del sulfato de magnesio.
// El simulador ya mataba por hipermagnesemia por encima de 12 mg/dL y no había
// nada entre medias: el residente no tenía forma de ver que a los 9 se pierden
// los reflejos, que es justamente la señal que manda suspender la infusión. La
// barra pone el nivel, la ventana 4-7 y los dos umbrales de toxicidad en la
// misma línea, con los reflejos al lado — porque lo que se explora a pie de
// cama es el reflejo, no el nivel, y el reflejo va por delante.
//
// La otra pieza es el tono uterino, que es lo que para la hemorragia postparto.
// Se muestra junto a la tasa de sangrado para que la relación sea visible: el
// tono sube, el sangrado baja. Transfundir no mueve ninguno de los dos.
/* eslint-disable react/forbid-dom-props */

import React from 'react';
import { useShallow }        from 'zustand/react/shallow';
import { usePatientStore }   from '../../store/usePatientStore';
import { usePathologyStore } from '../../store/usePathologyStore';
import { MG_THERAPEUTIC, MG_TOXICITY } from '../../core/ObstetricEngine';

type Tono = 'ok' | 'warn' | 'alert';
const TONE: Record<Tono, { fg: string; bg: string; border: string }> = {
  ok:    { fg: '#34d399', bg: 'rgba(52,211,153,0.07)',  border: 'rgba(52,211,153,0.28)' },
  warn:  { fg: '#fbbf24', bg: 'rgba(251,191,36,0.07)',  border: 'rgba(251,191,36,0.30)' },
  alert: { fg: '#f87171', bg: 'rgba(248,113,113,0.08)', border: 'rgba(248,113,113,0.32)' },
};

/** Lectura clínica de los reflejos: es lo que se explora, no el número. */
function leerReflejos(r: number): { texto: string; tono: Tono } {
  if (r < 0.5) return { texto: 'Abolidos — toxicidad', tono: 'alert' };
  if (r < 1.5) return { texto: 'Hipoactivos', tono: 'warn' };
  if (r <= 2.5) return { texto: 'Normales', tono: 'ok' };
  if (r <= 3.5) return { texto: 'Hiperreflexia', tono: 'warn' };
  return { texto: 'Clonus — irritabilidad cortical', tono: 'alert' };
}

function Bloque({ tono, titulo, cuerpo, pie }: {
  tono: Tono; titulo: string; cuerpo: string; pie?: string;
}) {
  const t = TONE[tono];
  return (
    <div style={{
      background: t.bg, border: `1px solid ${t.border}`, borderRadius: 7,
      padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 2,
    }}>
      <div style={{
        fontSize: '0.4rem', fontWeight: 900, letterSpacing: '0.14em',
        color: '#64748b', fontFamily: 'ui-monospace, monospace',
      }}>
        {titulo}
      </div>
      <div style={{ fontSize: '0.62rem', fontWeight: 700, color: t.fg, lineHeight: 1.25 }}>
        {cuerpo}
      </div>
      {pie && (
        <div style={{ fontSize: '0.44rem', color: '#94a3b8', lineHeight: 1.45 }}>{pie}</div>
      )}
    </div>
  );
}

/** Barra del magnesio: nivel, ventana terapéutica y umbrales de toxicidad. */
function BarraMagnesio({ nivel }: { nivel: number }) {
  const MAX = 14;
  const pct = (x: number) => `${Math.max(0, Math.min(100, (x / MAX) * 100))}%`;
  const tono: Tono =
      nivel >= MG_TOXICITY.respiratory ? 'alert'
    : nivel >= MG_TOXICITY.areflexia   ? 'alert'
    : nivel >= MG_THERAPEUTIC.low && nivel <= MG_THERAPEUTIC.high ? 'ok'
    : 'warn';
  const t = TONE[tono];
  const etiqueta =
      nivel >= MG_TOXICITY.arrest       ? 'Riesgo de parada cardíaca'
    : nivel >= MG_TOXICITY.respiratory  ? 'Depresión respiratoria'
    : nivel >= MG_TOXICITY.areflexia    ? 'Arreflexia — suspender infusión'
    : nivel > MG_THERAPEUTIC.high       ? 'Por encima del rango'
    : nivel >= MG_THERAPEUTIC.low       ? 'En rango terapéutico'
    : 'Infraterapéutico — no protege';

  return (
    <div style={{
      background: t.bg, border: `1px solid ${t.border}`, borderRadius: 7, padding: '6px 8px',
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
        <span style={{
          fontSize: '0.4rem', fontWeight: 900, letterSpacing: '0.12em',
          color: '#64748b', fontFamily: 'ui-monospace, monospace',
        }}>
          SULFATO DE MAGNESIO
        </span>
        <span style={{ fontSize: '0.7rem', fontWeight: 800, color: t.fg, fontVariantNumeric: 'tabular-nums' }}>
          {nivel.toFixed(1)}
          <span style={{ fontSize: '0.38rem', color: '#64748b', marginLeft: 2 }}>mg/dL</span>
        </span>
      </div>

      <div style={{
        position: 'relative', height: 9, marginTop: 5, marginBottom: 3,
        background: 'rgba(255,255,255,0.05)', borderRadius: 3, overflow: 'hidden',
      }}>
        {/* Ventana terapéutica 4-7 */}
        <div style={{
          position: 'absolute', left: pct(MG_THERAPEUTIC.low), top: 0, bottom: 0,
          width: `${((MG_THERAPEUTIC.high - MG_THERAPEUTIC.low) / MAX) * 100}%`,
          background: 'rgba(52,211,153,0.22)',
        }} />
        {/* Umbrales de toxicidad */}
        {[MG_TOXICITY.areflexia, MG_TOXICITY.respiratory, MG_TOXICITY.arrest].map(u => (
          <div key={u} style={{
            position: 'absolute', left: pct(u), top: 0, bottom: 0, width: 1,
            background: 'rgba(248,113,113,0.65)',
          }} />
        ))}
        {/* Nivel actual */}
        <div style={{
          position: 'absolute', left: pct(nivel), top: -2, bottom: -2, width: 2,
          background: t.fg,
        }} />
      </div>

      <div style={{
        display: 'flex', justifyContent: 'space-between',
        fontSize: '0.33rem', color: '#475569', fontVariantNumeric: 'tabular-nums',
      }}>
        <span>0</span><span>4 — 7 terapéutico</span><span>9 ROT</span><span>10 FR</span><span>12 PCR</span>
      </div>
      <div style={{ fontSize: '0.46rem', fontWeight: 700, color: t.fg, marginTop: 3 }}>
        {etiqueta}
      </div>
    </div>
  );
}

export default function ObstetricPanel() {
  const v = usePatientStore(useShallow(s => ({
    magnesio: s.vitals.magnesiumMgdL ?? 2,
    reflejos: s.vitals.reflexes ?? 2,
    map: s.vitals.meanArterialPressure ?? 90,
    fr: s.vitals.respiratoryRate ?? 16,
    sangrado: s.hemorrhageRate ?? 0,
  })));
  const obs = usePathologyStore(useShallow(s => ({
    activo: s.obstetric.isActive,
    subtipo: s.obstetric.subtype,
    tono: s.obstetric.uterineTone,
    riesgo: s.obstetric.seizureRisk,
    convulsiones: s.obstetric.seizureCount,
    parto: s.obstetric.delivered,
  })));
  const performDelivery = usePathologyStore(s => s.performDelivery);

  if (!obs.activo) {
    return (
      <div style={{
        padding: '10px 12px', border: '1px dashed rgba(255,255,255,0.10)',
        borderRadius: 8, color: '#475569', fontSize: '0.5rem', textAlign: 'center',
      }}>
        Sin cuadro obstétrico activo
      </div>
    );
  }

  const refl = leerReflejos(v.reflejos);
  const esHPP = obs.subtipo === 'hpp_atonia';
  const tonoSangrado: Tono = v.sangrado > 1.2 ? 'alert' : v.sangrado > 0.3 ? 'warn' : 'ok';
  const tonoRiesgo: Tono = obs.riesgo > 0.5 ? 'alert' : obs.riesgo > 0.2 ? 'warn' : 'ok';
  const tonoMap: Tono = v.map >= 125 ? 'alert' : v.map >= 110 ? 'warn' : 'ok';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <span style={{
        fontSize: '0.4rem', fontWeight: 900, letterSpacing: '0.16em',
        color: '#64748b', fontFamily: 'ui-monospace, monospace',
      }}>
        VIGILANCIA OBSTÉTRICA
      </span>

      {/* El magnesio y los reflejos, juntos: el reflejo va por delante del nivel. */}
      <BarraMagnesio nivel={v.magnesio} />
      <Bloque
        tono={refl.tono}
        titulo="REFLEJOS OSTEOTENDINOSOS"
        cuerpo={refl.texto}
        pie={`${v.reflejos.toFixed(1)}/4 · FR ${Math.round(v.fr)} rpm`}
      />

      {esHPP ? (
        <>
          <Bloque
            tono={obs.tono > 0.75 ? 'ok' : obs.tono > 0.4 ? 'warn' : 'alert'}
            titulo="TONO UTERINO"
            cuerpo={obs.tono > 0.75 ? 'Útero contraído'
                  : obs.tono > 0.4  ? 'Tono parcial'
                  : 'Atonía — útero blando'}
            pie={`${(obs.tono * 100).toFixed(0)} % · lo que cierra el sangrado es el tono, no el volumen`}
          />
          <Bloque
            tono={tonoSangrado}
            titulo="SANGRADO ACTIVO"
            cuerpo={v.sangrado > 0.05 ? `${(v.sangrado * 60).toFixed(0)} mL/min` : 'Detenido'}
            pie={v.sangrado > 0.05 ? 'Uterotónicos: oxitocina, carbetocina, misoprostol' : undefined}
          />
        </>
      ) : (
        <>
          <Bloque
            tono={tonoMap}
            titulo="PRESIÓN ARTERIAL MEDIA"
            cuerpo={`${Math.round(v.map)} mmHg`}
            pie="El sulfato de Mg no la baja: labetalol o hidralazina"
          />
          <Bloque
            tono={tonoRiesgo}
            titulo="RIESGO CONVULSIVO"
            cuerpo={obs.riesgo > 0.5 ? 'Alto' : obs.riesgo > 0.2 ? 'Moderado' : 'Bajo'}
            pie={`${obs.convulsiones === 1 ? '1 convulsión' : `${obs.convulsiones} convulsiones`} · el magnesio lo suprime dentro de su ventana`}
          />
        </>
      )}

      {/* El parto: único tratamiento definitivo de la preeclampsia. */}
      {!esHPP && (
        <button
          type="button"
          onClick={() => { if (!obs.parto) performDelivery(); }}
          disabled={obs.parto}
          style={{
            padding: '5px 8px', borderRadius: 6,
            cursor: obs.parto ? 'default' : 'pointer', textAlign: 'left',
            background: obs.parto ? 'rgba(52,211,153,0.10)' : 'rgba(236,72,153,0.12)',
            border: `1px solid ${obs.parto ? 'rgba(52,211,153,0.40)' : 'rgba(236,72,153,0.42)'}`,
            color: obs.parto ? '#6ee7b7' : '#f9a8d4',
            fontSize: '0.46rem', fontWeight: 700, fontFamily: 'ui-monospace, monospace',
          }}
        >
          {obs.parto
            ? 'GESTACIÓN FINALIZADA — la preeclampsia cede en horas'
            : 'FINALIZAR GESTACIÓN — único tratamiento definitivo'}
        </button>
      )}
    </div>
  );
}
