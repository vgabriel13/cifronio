import type { GrooveTemplate } from "@/lib/vs/grooves/types";
import { FORRO_XOTE_GROOVE } from "@/lib/vs/grooves/forro";
import {
  SERTANEJO_BALADA_GROOVE,
  SERTANEJO_GUARANIA_GROOVE,
  SERTANEJO_UNIVERSITARIO_GROOVE,
} from "@/lib/vs/grooves/sertanejo";

export const GROOVE_TEMPLATES: Record<string, GrooveTemplate> = {
  forro_xote: FORRO_XOTE_GROOVE,
  sertanejo_universitario: SERTANEJO_UNIVERSITARIO_GROOVE,
  sertanejo_balada: SERTANEJO_BALADA_GROOVE,
  guarania_modao: SERTANEJO_GUARANIA_GROOVE,
};

export function getGrooveTemplateForStyle(styleId: string): GrooveTemplate | null {
  return GROOVE_TEMPLATES[styleId] ?? null;
}
