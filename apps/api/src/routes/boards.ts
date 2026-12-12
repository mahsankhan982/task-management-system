import { Router } from "express";
import { db } from "../db/pool";

const router = Router();

const boardManagerRoles = new Set(["Manager", "Admin", "Coordinator", "Team Lead"]);
const canManageBoards = (role: string | undefined) => boardManagerRoles.has(role ?? "");
const permanentBoardNames = new Set([
  "creative", "creative board",
  "website", "website board",
  "digital", "digital board",
  "qa", "qa board",
]);
const isPermanentBoard = (board: { name?: string; is_system?: boolean }) =>
  Boolean(board.is_system) || permanentBoardNames.has(String(board.name ?? "").trim().toLowerCase());

let boardSetupPromise: Promise<void> | null = null;

async function ensureBoardManagementSupport() {
  if (!boardSetupPromise) {
    boardSetupPromise = (async () => {
      await db.query(
        "ALTER TABLE boards ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT FALSE"
      );
      await db.query(
        "ALTER TABLE boards ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE"
      );
      await db.query(
        `UPDATE boards
         SET is_system=TRUE
         WHERE is_system IS DISTINCT FROM TRUE
           AND LOWER(TRIM(name)) IN ('creative','creative board','website','website board','digital','digital board','qa','qa board')`
      );
      await db.query(
        "ALTER TABLE workflow_stages ADD COLUMN IF NOT EXISTS created_by BIGINT"
      );
      await db.query(
        "ALTER TABLE workflow_stages ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT FALSE"
      );
    })().catch((error) => {
      boardSetupPromise = null;
      throw error;
    });
  }

  await boardSetupPromise;
}

const defaultWorkflow = [
  ["To Do", 1],
  ["In Progress", 2],
  ["Waiting for Review", 3],
  ["For Posting", 4],
  ["Completed", 5],
] as const;

router.get("/", async (_req, res) => {
  try {
    await ensureBoardManagementSupport();
    const result = await db.query(
      "SELECT b.*, t.name AS team_name FROM boards b LEFT JOIN teams t ON t.id = b.team_id WHERE COALESCE(b.is_archived,FALSE)=FALSE ORDER BY b.created_at DESC"
    );
    return res.status(200).json({ success: true, data: result.rows });
  } catch (error) {
    console.error("Get boards failed:", error);
    return res.status(500).json({ success: false, message: "Unable to fetch boards" });
  }
});

router.post("/", async (req, res) => {
  const client = await db.connect();

  try {
    await ensureBoardManagementSupport();
    if (!canManageBoards(req.user!.role)) {
      return res.status(403).json({ success: false, message: "Only a Team Lead, Coordinator or Manager can create boards" });
    }
    const { name, description, team_id } = req.body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ success: false, message: "Board name is required" });
    }

    await client.query("BEGIN");

    const result = await client.query(
      "INSERT INTO boards (name, description, team_id, created_by) VALUES ($1, $2, $3, $4) RETURNING *",
      [name.trim(), description ?? null, team_id ?? null, req.user!.id]
    );

    const board = result.rows[0];

    for (const [stageName, position] of defaultWorkflow) {
      await client.query(
        "INSERT INTO workflow_stages (board_id, name, position, created_by, is_system) VALUES ($1, $2, $3, $4, TRUE)",
        [board.id, stageName, position, req.user!.id]
      );
    }

    await client.query("COMMIT");
    return res.status(201).json({ success: true, data: board });
  } catch (error: any) {
    await client.query("ROLLBACK");

    if (error?.code === "23503") {
      return res.status(400).json({ success: false, message: "Invalid team or creator" });
    }

    console.error("Create board failed:", error);
    return res.status(500).json({ success: false, message: "Unable to create board" });
  } finally {
    client.release();
  }
});

router.patch("/:id", async (req, res) => {
  try {
    await ensureBoardManagementSupport();
    if (!canManageBoards(req.user!.role)) {
      return res.status(403).json({ success: false, message: "Not authorized to edit boards" });
    }

    const existing = await db.query("SELECT id,name,is_system FROM boards WHERE id=$1", [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ success: false, message: "Board not found" });
    if (isPermanentBoard(existing.rows[0])) {
      return res.status(403).json({ success: false, message: "Permanent boards cannot be edited" });
    }
    const { name, description, team_id } = req.body;

    if (name !== undefined && (typeof name !== "string" || !name.trim())) {
      return res.status(400).json({ success: false, message: "Board name cannot be empty" });
    }

    const result = await db.query(
      `UPDATE boards
       SET name = COALESCE($1, name),
           description = CASE WHEN $2::boolean THEN $3 ELSE description END,
           team_id = CASE WHEN $4::boolean THEN $5 ELSE team_id END,
           updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [
        name === undefined ? null : name.trim(),
        description !== undefined,
        description ?? null,
        team_id !== undefined,
        team_id ?? null,
        req.params.id,
      ]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: "Board not found" });
    }

    return res.status(200).json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    if (error?.code === "23503") {
      return res.status(400).json({ success: false, message: "Invalid team" });
    }

    console.error("Update board failed:", error);
    return res.status(500).json({ success: false, message: "Unable to update board" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    await ensureBoardManagementSupport();
    if (!canManageBoards(req.user!.role)) {
      return res.status(403).json({ success: false, message: "Not authorized to delete boards" });
    }

    const existing = await db.query("SELECT id,name,is_system FROM boards WHERE id=$1", [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ success: false, message: "Board not found" });
    if (isPermanentBoard(existing.rows[0])) {
      return res.status(403).json({ success: false, message: "Permanent boards cannot be deleted" });
    }
    const result = await db.query(
      `UPDATE boards
       SET is_archived=TRUE,
           name=LEFT(name, 70) || ' [deleted-' || id || ']',
           updated_at=NOW()
       WHERE id=$1
       RETURNING id`,
      [req.params.id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: "Board not found" });
    }

    return res.status(200).json({ success: true, message: "Board deleted" });
  } catch (error) {
    console.error("Delete board failed:", error);
    return res.status(500).json({ success: false, message: "Unable to delete board" });
  }
});

export default router;
