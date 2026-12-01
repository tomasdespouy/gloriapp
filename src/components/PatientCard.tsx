"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { MessageSquare, Play, X, Volume2, Lock, CalendarClock } from "lucide-react";
import { getPatientImageUrl, getPatientVideoUrl } from "@/lib/patient-assets";
import { formatChileDateTime } from "@/lib/datetime-cl";

export type PatientLockReason = "not_scheduled" | "not_yet_time" | "cooldown";

interface PatientCardProps {
  id: string;
  name: string;
  age: number;
  occupation: string | null;
  quote: string;
  difficultyLevel: string;
  tags?: string[];
  activeConversationId?: string;
  country?: string | null;
  hasVoice?: boolean;
  showDifficulty?: boolean;
  /**
   * Programa de certificación: ¿el admin habilitó este paciente para el
   * programa? false = gris + candado, sin ninguna acción posible (no
   * confundir con lockReason, que es sobre la AGENDA de un paciente ya
   * habilitado). Default true: el resto de la plataforma no usa esto.
   */
  enabled?: boolean;
  /** Solo aplica cuando enabled=true — nunca gris, cambia el CTA. */
  lockReason?: PatientLockReason | null;
  unlocksAt?: string | null;
  /** Horario agendado (ISO UTC), si el alumno ya agendó este paciente. */
  scheduledAt?: string | null;
  /** Se muestra en vez del botón principal cuando el cupo YA llegó (para reprogramar). */
  canReschedule?: boolean;
  onScheduleClick?: () => void;
  /**
   * Piloto de voz (docs/specs/paciente-voz-latam): variante autorizada pero
   * sin pantalla de conversación todavía (Etapa 2/3). Gris, sin acción,
   * prioridad sobre cualquier otro estado (candado de certificación, sesión
   * activa, etc.) — no confundir con `enabled=false`, que es "no te toca
   * verlo"; acá SÍ le toca verlo, solo que aún no se puede usar.
   */
  comingSoon?: boolean;
}

const countryFlagSrc: Record<string, string> = {
  "Chile": "/flags/cl.png",
  "Perú": "/flags/pe.png",
  "Colombia": "/flags/co.png",
  "México": "/flags/mx.png",
  "Argentina": "/flags/ar.png",
  "República Dominicana": "/flags/do.png",
  "Venezuela": "/flags/ve.png",
};

const difficultyLabels: Record<string, { label: string; color: string; emoji: string }> = {
  beginner: { label: "Principiante", color: "bg-green-100 text-green-700", emoji: "🌱" },
  intermediate: { label: "Intermedio", color: "bg-yellow-100 text-yellow-700", emoji: "🌿" },
  advanced: { label: "Avanzado", color: "bg-red-100 text-red-700", emoji: "🌳" },
};

const tagEmojis: Record<string, string> = {
  duelo: "🕊️",
  insomnio: "😴",
  pareja: "💑",
  ansiedad: "😰",
  masculinidad: "👨",
  autoestima: "🪞",
  aislamiento: "🏠",
  personalidad: "🎭",
  abandono: "💔",
  resistencia: "🛡️",
  transferencia: "🔄",
  universitario: "🎓",
  adulto_mayor: "👴",
  ideacion: "⚠️",
  depresión: "🌧️",
  trauma: "🩹",
  familia: "👨‍👩‍👧",
  trabajo: "💼",
  adiccion: "🔗",
  social: "👥",
};

export default function PatientCard({ id, name, age, occupation, quote, difficultyLevel, tags, activeConversationId, country, hasVoice, showDifficulty = false, enabled = true, lockReason = null, unlocksAt = null, scheduledAt = null, canReschedule = false, onScheduleClick, comingSoon = false }: PatientCardProps) {
  const grayed = comingSoon || !enabled;
  const [showVideoModal, setShowVideoModal] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const difficulty = difficultyLabels[difficultyLevel] || difficultyLabels.beginner;

  // Only load video when card is visible in viewport
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setIsVisible(true); observer.disconnect(); } },
      { rootMargin: "200px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const videoSlug = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-");
  const initials = name.split(" ").map((n) => n[0]).join("").slice(0, 2);
  const videoUrl = getPatientVideoUrl(videoSlug);
  const imageUrl = getPatientImageUrl(videoSlug);

  const hasActiveSession = !!activeConversationId;
  const chatHref = hasActiveSession
    ? `/chat/${id}?conversationId=${activeConversationId}`
    : `/chat/${id}`;

  return (
    <>
      <div ref={cardRef} className={`bg-white rounded-xl shadow-sm p-4 sm:p-6 flex flex-col items-center relative ${grayed ? "opacity-60" : ""} ${enabled && !comingSoon && lockReason ? (lockReason === "not_scheduled" ? "ring-1 ring-amber-300" : "ring-1 ring-sidebar/40") : ""}`}>
        {grayed && (
          <div className="absolute -top-2 -right-2 z-10 w-8 h-8 rounded-full bg-gray-700 text-white flex items-center justify-center shadow-sm" title="No habilitado">
            <Lock size={14} />
          </div>
        )}
        {enabled && !comingSoon && lockReason && (
          <div
            className={`absolute -top-2 -right-2 z-10 w-8 h-8 rounded-full text-white flex items-center justify-center shadow-sm ${lockReason === "not_scheduled" ? "bg-amber-500" : "bg-sidebar"}`}
            title={lockReason === "not_scheduled" ? "Por agendar" : "Agendada"}
          >
            <CalendarClock size={14} />
          </div>
        )}
        {/* Difficulty badge — top left (solo admin/superadmin) */}
        {showDifficulty && (
          <span className={`absolute top-3 left-3 text-[10px] px-2 py-0.5 rounded-full font-medium ${difficulty.color}`}>
            {difficulty.label}
          </span>
        )}

        {/* Voice icon — corre a la derecha solo si el badge de dificultad está visible */}
        {hasVoice && (
          <span title="Modo voz disponible" className={`absolute top-3 ${showDifficulty ? "left-[110px]" : "left-3"} text-sidebar opacity-60`}>
            <Volume2 size={14} />
          </span>
        )}

        {/* Country flag — top right */}
        {country && countryFlagSrc[country] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={countryFlagSrc[country]}
            alt={country}
            title={country}
            className="absolute top-3 right-3 w-6 h-4 rounded-sm object-cover shadow-sm border border-gray-100"
          />
        )}

        {/* Avatar video — clickable to expand */}
        <button
          onClick={() => setShowVideoModal(true)}
          className={`w-24 h-24 rounded-full overflow-hidden bg-sidebar flex items-center justify-center mb-4 cursor-pointer hover:ring-2 hover:ring-sidebar/30 transition-all ${grayed ? "grayscale" : ""}`}
        >
          {isVisible ? (
            <video
              src={videoUrl}
              poster={imageUrl}
              autoPlay
              loop
              muted
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
              onError={(e) => {
                const target = e.currentTarget;
                target.style.display = "none";
                const img = document.createElement("img");
                img.src = imageUrl;
                img.alt = name;
                img.className = "w-full h-full object-cover";
                img.onerror = () => {
                  img.style.display = "none";
                  target.parentElement!.innerHTML = `<span class="text-white text-xl font-bold">${initials}</span>`;
                };
                target.parentElement!.appendChild(img);
              }}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl} alt={name} className="w-full h-full object-cover" />
          )}
        </button>

        {/* Name & Age */}
        <h3 className="text-lg font-bold text-gray-900 mb-1">{name}</h3>
        <p className="text-sm text-gray-500 mb-1">{age} años &middot; {occupation}</p>

        {/* Action */}
        {comingSoon ? (
          <p className="text-xs text-gray-400 text-center leading-snug">
            Conversación por voz — disponible próximamente.
          </p>
        ) : !enabled ? (
          <p className="text-xs text-gray-400 text-center leading-snug">
            No habilitado para este programa todavía.
          </p>
        ) : lockReason ? (
          <div className="w-full space-y-1.5">
            <p className="text-xs text-gray-500 text-center leading-snug">
              {lockReason === "not_scheduled" && "Agenda tu próxima sesión: elige el día y la hora."}
              {lockReason === "not_yet_time" && (scheduledAt || unlocksAt) && `Agendada para el ${formatChileDateTime(scheduledAt || unlocksAt)} (hora de Chile).`}
              {lockReason === "cooldown" && unlocksAt && `Podrás empezar desde el ${formatChileDateTime(unlocksAt)} (hora de Chile), por el mínimo entre sesiones.`}
            </p>
            {lockReason !== "not_scheduled" && (
              <p className="text-[11px] text-gray-400 text-center leading-snug">
                Puedes adelantarla o posponerla, respetando el mínimo de horas entre sesiones.
              </p>
            )}
            {onScheduleClick && (
              <button
                onClick={onScheduleClick}
                className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-medium transition-colors w-full cursor-pointer ${
                  lockReason === "not_scheduled"
                    ? "text-white bg-btn-action hover:bg-btn-action-hover"
                    : "text-sidebar bg-white border border-sidebar/40 hover:bg-sidebar/5"
                }`}
              >
                <CalendarClock size={16} />
                {lockReason === "not_scheduled" ? "Agendar" : "Reagendar"}
              </button>
            )}
          </div>
        ) : (
          <div className="w-full space-y-1.5">
            <Link
              href={chatHref}
              className={`flex items-center justify-center gap-2 text-white py-2.5 px-4 rounded-lg text-sm font-medium transition-colors w-full ${
                hasActiveSession
                  ? "bg-amber-500 hover:bg-amber-600"
                  : "bg-btn-action hover:bg-btn-action-hover"
              }`}
            >
              {hasActiveSession ? <Play size={16} /> : <MessageSquare size={16} />}
              {hasActiveSession ? "Retomar conversación" : "Iniciar conversación"}
            </Link>
            {canReschedule && onScheduleClick && !hasActiveSession && (
              <button
                onClick={onScheduleClick}
                className="w-full text-center text-xs text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                {scheduledAt ? "Reagendar" : "Agendar para otro momento"}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Video modal */}
      {showVideoModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70"
          onClick={() => setShowVideoModal(false)}
        >
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setShowVideoModal(false)}
              className="absolute -top-10 right-0 text-white/80 hover:text-white"
            >
              <X size={24} />
            </button>
            <div className="rounded-2xl overflow-hidden" style={{ width: 300, height: 300 }}>
              <video
                src={videoUrl}
                poster={imageUrl}
                autoPlay
                loop
                muted
                playsInline
                className="w-full h-full object-cover"
                onError={(e) => {
                  const target = e.currentTarget;
                  target.style.display = "none";
                  const img = document.createElement("img");
                  img.src = imageUrl;
                  img.alt = name;
                  img.className = "w-full h-full object-cover";
                  target.parentElement!.appendChild(img);
                }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
