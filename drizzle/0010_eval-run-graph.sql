ALTER TABLE "pipeline_run" ALTER COLUMN "graph_snapshot" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_run" ADD COLUMN "graph_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "pipeline_run" ADD CONSTRAINT "pipeline_run_has_graph" CHECK ("pipeline_run"."graph_snapshot" is not null or "pipeline_run"."eval_run_id" is not null);