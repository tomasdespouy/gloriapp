"use client";

import { useMemo, useState } from "react";
import { CalendarClock, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { chileLocalToUtcIso, utcIsoToChileLocal, formatChileDateTime } from "@/lib/datetime-cl";

// "viernes, 3 de octubre de 2026, 15:00" — siempre en hora Chile, sin importar
// la zona horaria del navegador del alumno.
function formatChileLong(iso: string): string {
  return new Intl.DateTimeFormat("es-CL", {
    timeZone: "America/Santiago",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

interface Props {
  patientId: string;
  patientName: string;
  currentScheduledAt: string | null;
  minHoursBetweenSessions: number;
  /** Fin de la última sesión del alumno (cualquier paciente), o null si aún no tiene. */
  lastSessionEndedAt?: string | null;
  onClose: () => void;
  onScheduled: (patientId: string, scheduledAtIso: string) => void;
}

export default function PatientScheduleModal({
  patientId, patientName, currentScheduledAt, minHoursBetweenSessions, lastSessionEndedAt = null, onClose, onScheduled,
}: Props) {
  // Lo más temprano que el servidor va a aceptar por el mínimo entre sesiones,
  // contado desde el fin de la última sesión. Se muestra de entrada: antes el
  // modal decía "puedes adelantarla" sin decir hasta cuándo, y una alumna
  // intentó adelantar a una hora imposible sin entender por qué no la dejaba.
  // (El servidor también exige distancia con los cupos de OTROS pacientes;
  // eso sigue apareciendo como error al agendar.)
  const earliestIso = useMemo(() => {
    if (!lastSessionEndedAt) return null;
    const t = new Date(lastSessionEndedAt).getTime() + minHoursBetweenSessions * 60 * 60 * 1000;
    return t > Date.now() ? new Date(t).toISOString() : null;
  }, [lastSessionEndedAt, minHoursBetweenSessions]);

  const [cuando, setCuando] = useState(() =>
    utcIsoToChileLocal(currentScheduledAt || earliestIso || new Date(Date.now() + minHoursBetweenSessions * 60 * 60 * 1000).toISOString()),
  );
  const [saving, setSaving] = useState(false);

  // Instante real que se va a guardar, releído en hora Chile: es lo que el
  // alumno confirma visualmente antes de agendar.
  const previewIso = useMemo(() => {
    try {
      return chileLocalToUtcIso(cuando);
    } catch {
      return null;
    }
  }, [cuando]);
  const nowChile = formatChileDateTime(new Date().toISOString());
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    let iso: string;
    try {
      iso = chileLocalToUtcIso(cuando);
    } catch {
      setError("Fecha inválida.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/patients/${patientId}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduledAt: iso }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.error === "collision") {
          setError(
            earliestIso && new Date(iso).getTime() < new Date(earliestIso).getTime()
              ? `Ese horario es muy pronto: deben pasar al menos ${data.minHours} horas desde que terminó tu última sesión. Lo más temprano posible es el ${formatChileLong(earliestIso)} (hora de Chile).`
              : `Ese horario queda muy cerca de otra sesión agendada: necesitas al menos ${data.minHours} horas de diferencia entre sesiones.`,
          );
        } else {
          setError(data?.error || "No se pudo agendar.");
        }
        return;
      }
      toast.success(currentScheduledAt ? "Sesión reagendada" : "Sesión agendada");
      onScheduled(patientId, data.scheduledAt);
      onClose();
    } catch {
      setError("Error de conexión. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-sidebar/10 flex items-center justify-center">
              <CalendarClock size={18} className="text-sidebar" />
            </div>
            <h3 className="text-base font-bold text-gray-900">
              {currentScheduledAt ? "Reagendar" : "Agendar"} sesión
            </h3>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 cursor-pointer">
            <X size={18} />
          </button>
        </div>

        <p className="text-sm text-gray-600">
          Paciente: <strong>{patientName}</strong>
        </p>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-gray-600 uppercase tracking-wide">
            Fecha y hora (hora de Chile)
          </label>
          <input
            type="datetime-local"
            value={cuando}
            onChange={(e) => setCuando(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sidebar/30"
          />
          {previewIso && (
            <p className="text-sm text-gray-700">
              Quedará agendada para el <strong>{formatChileLong(previewIso)}</strong> (hora de Chile).
            </p>
          )}
          <p className="text-xs text-gray-400">
            Ahora en Chile son las {nowChile}.
          </p>
          {earliestIso && (
            <p className="text-sm text-gray-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Lo más temprano que puedes agendar es el <strong>{formatChileLong(earliestIso)}</strong> (hora de Chile): deben pasar al menos {minHoursBetweenSessions} horas desde que terminó tu última sesión.
            </p>
          )}
          <p className="text-xs text-gray-400">
            Debe haber al menos {minHoursBetweenSessions} horas de diferencia con tus otros pacientes agendados o sesiones ya realizadas.
          </p>
        </div>

        {error && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            onClick={submit}
            disabled={saving}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-sidebar text-white hover:opacity-90 disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            {currentScheduledAt ? "Reagendar" : "Agendar"}
          </button>
          <button
            onClick={onClose}
            disabled={saving}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-gray-100 text-gray-600 hover:bg-gray-200 cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
