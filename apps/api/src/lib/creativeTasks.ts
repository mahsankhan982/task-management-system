import type { PoolClient } from 'pg';

const coreNames = new Set(['To Do','In Progress','Waiting for Review','Review','Waiting for Lead','For Posting','Completed']);
const creativeNames = new Set(['creative','creative board']);
type Stage = {id:number|string;board_id:number|string;name:string;is_system?:boolean;is_archived?:boolean};
type TaskRow = {board_id:number|string;stage_id:number|string;stage_name?:string;creative_list_id?:number|string|null;[key:string]:unknown};
type QueryClient = Pick<PoolClient,'query'>;

export function isCreativeList(stage: Stage) { return !stage.is_system && !coreNames.has(stage.name); }
export function isCreativeStatus(name: string) { return coreNames.has(name); }

export async function creativeContexts(client: QueryClient, boardIds: Array<number|string>) {
  const ids=[...new Set(boardIds.map(Number).filter(id=>Number.isSafeInteger(id)&&id>0))];
  const contexts=new Map<number,{stages:Stage[];rootId:number}>();
  if(!ids.length)return contexts;
  const result = await client.query<{
    board_id: string;
    root_id: string;
    stage: Stage | null;
  }>(`SELECT b.id AS board_id, COALESCE(b.parent_board_id, b.id) AS root_id,
      CASE WHEN w.id IS NOT NULL THEN json_build_object(
        'id', w.id::text, 'board_id', w.board_id::text, 'name', w.name,
        'is_system', w.is_system, 'is_archived', w.is_archived
      ) END AS stage
    FROM boards b
    LEFT JOIN boards parent ON parent.id = b.parent_board_id
    LEFT JOIN workflow_stages w ON w.board_id = b.id
    WHERE b.id = ANY($1::bigint[])
      AND (LOWER(BTRIM(b.name)) = ANY($2::text[]) OR LOWER(BTRIM(parent.name)) = ANY($2::text[]))`,
  [ids, [...creativeNames]]);
  for (const row of result.rows) {
    const boardId = Number(row.board_id);
    const context = contexts.get(boardId) ?? { rootId: Number(row.root_id), stages: [] };
    if (row.stage) context.stages.push(row.stage);
    contexts.set(boardId, context);
  }
  return contexts;
}

export function creativeCategory(task: TaskRow, stages: Stage[]) {
  const linked=stages.find(stage=>Number(stage.id)===Number(task.creative_list_id)&&isCreativeList(stage));
  const legacy=stages.find(stage=>Number(stage.id)===Number(task.stage_id)&&isCreativeList(stage));
  return linked??legacy;
}

/** Read-only projection: original list IDs and task records remain intact. */
export async function creativeTaskViews<T extends TaskRow>(client: QueryClient, tasks: T[]): Promise<T[]> {
  const contexts=await creativeContexts(client,tasks.map(task=>task.board_id));
  return tasks.map(task=>{
    const context=contexts.get(Number(task.board_id));if(!context)return task;
    const category=creativeCategory(task,context.stages);
    const rawStage=context.stages.find(stage=>Number(stage.id)===Number(task.stage_id));
    const todo=context.stages.find(stage=>stage.name==='To Do'&&!stage.is_archived);
    const legacy=Boolean(rawStage&&isCreativeList(rawStage));
    return {...task,is_creative:true,creative_list_id:category?.id??null,
      ...(legacy&&todo?{stage_id:todo.id,stage_name:'To Do'}:{})};
  });
}
