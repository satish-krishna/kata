import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinCheckKind } from '@bindings/HoshinCheckKind';
import type { HoshinFileStatus } from '@bindings/HoshinFileStatus';
import type { HoshinStage } from '@bindings/HoshinStage';
import type { HoshinStepName } from '@bindings/HoshinStepName';
import type { HoshinTaskStatus } from '@bindings/HoshinTaskStatus';

/* The words the change screens show for the library's values. Wording only: what each value means is decided in
 * `kata_sdlc::repo`. */

export const STAGE_WORD: Record<HoshinStage, string> = {
  intentDraft: 'Intent draft',
  intentRejected: 'Intent rejected',
  readyForSpec: 'Ready for spec',
  specDraft: 'Spec draft',
  specRejected: 'Spec rejected',
  readyToPlan: 'Ready to plan',
  planDraft: 'Plan draft',
  planRejected: 'Plan rejected',
  readyToBuild: 'Ready to build',
  building: 'Building',
  built: 'Built',
  reviewed: 'Reviewed',
};

/** The andon tone of each stage: waiting on the engineer, working, or settled. */
export const STAGE_TONE: Record<HoshinStage, 'neutral' | 'warning' | 'error' | 'success'> = {
  intentDraft: 'warning',
  intentRejected: 'error',
  readyForSpec: 'neutral',
  specDraft: 'warning',
  specRejected: 'error',
  readyToPlan: 'neutral',
  planDraft: 'warning',
  planRejected: 'error',
  readyToBuild: 'neutral',
  building: 'warning',
  built: 'success',
  reviewed: 'success',
};

export const ACTION_WORD: Record<HoshinAction, string> = {
  acceptIntent: 'Accept intent',
  rejectIntent: 'Reject intent',
  reviseIntent: 'Revise intent',
  writeSpec: 'Write spec',
  acceptSpec: 'Accept spec',
  rejectSpec: 'Reject spec',
  reviseSpec: 'Revise spec',
  writePlan: 'Write plan',
  acceptPlan: 'Accept plan',
  rejectPlan: 'Reject plan',
  revisePlan: 'Revise plan',
  build: 'Build',
  review: 'Review',
  done: 'Done',
};

export const TASK_WORD: Record<HoshinTaskStatus, string> = {
  planned: 'planned',
  'in-progress': 'in progress',
  red: 'red',
  green: 'green',
  done: 'done',
  blocked: 'blocked',
};

export const TASK_TONE: Record<HoshinTaskStatus, 'neutral' | 'warning' | 'error' | 'success'> = {
  planned: 'neutral',
  'in-progress': 'warning',
  red: 'error',
  green: 'warning',
  done: 'success',
  blocked: 'error',
};

export const CHECK_WORD: Record<HoshinCheckKind, string> = {
  intent: 'Intent',
  spec: 'Spec',
  plan: 'Plan',
  build: 'Build',
  review: 'Review',
};

export const STEP_WORD: Record<HoshinStepName, string> = {
  intent: 'Intent',
  spec: 'Spec',
  plan: 'Plan',
  build: 'Build',
  review: 'Review',
};

export const FILE_STATUS_WORD: Record<HoshinFileStatus, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
};

export const FILE_STATUS_TONE: Record<HoshinFileStatus, 'neutral' | 'warning' | 'error' | 'success'> = {
  added: 'success',
  modified: 'warning',
  deleted: 'error',
  renamed: 'neutral',
};
