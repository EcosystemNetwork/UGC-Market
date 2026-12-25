/** What people see while a job runs, by stage id. */

export const STAGE_LABELS: Record<string, string> = {
  analyze: "Analyzing the brief",
  audience: "Building the audience strategy",
  strategy: "Writing the campaign strategy",
  concepts: "Generating video concepts",
  scripts: "Writing scripts",
  shotList: "Building the shot list",
  deliverables: "Specifying deliverables",
  quality: "Compliance and quality check",
  brief: "Compiling the creator brief",
  marketing: "Compiling the recruitment kit",
  admin: "Compiling campaign administration",
  done: "Complete",
};

export const VIDEO_STAGE_LABELS: Record<string, string> = {
  prepare: "Preparing the presenter and product",
  frame: "Putting your product in the presenter's hands",
  adapt: "Adapting the script for an AI presenter",
  clips: "Generating video clips",
  assemble: "Editing: captions, product, end card",
  done: "Complete",
};

export function stageLabel(jobType: string, stage: string | null): string | null {
  return stage ? ((jobType === "video" ? VIDEO_STAGE_LABELS : STAGE_LABELS)[stage] ?? stage) : null;
}
