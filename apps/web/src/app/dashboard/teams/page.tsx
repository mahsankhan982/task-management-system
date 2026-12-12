"use client";
import UserAvatar from "@/components/profile/user-avatar";
import { Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, apiRequest } from "@/lib/api";
import { useRole } from "@/contexts/role-context";

type Role = "Manager" | "Coordinator" | "Team Lead" | "Team Member";
type Team = { id:number|string; name:string; description:string|null };
type User = { id:number|string; full_name:string; email:string; role:Role; team_id:number|string|null; is_active:boolean; avatar_url?:string|null };
const roles:Role[]=["Manager","Coordinator","Team Lead","Team Member"];
const unassigned = "unassigned";
const secondaryButton = "rounded-lg border border-[var(--theme-border)] px-3 py-2 font-semibold text-[var(--theme-text)] hover:border-[var(--theme-accent)]";
const teamButton = "mb-1 w-full rounded-xl border p-4 text-left transition-colors";

export default function TeamsPage(){
  const { role, user }=useRole();
  const canManage=role==="Manager";
  const canChangeStatus = user.role === "Manager" || user.role === "Admin";
  const [teams,setTeams]=useState<Team[]>([]);
  const [users,setUsers]=useState<User[]>([]);
  const [selected,setSelected]=useState("");
  const [error,setError]=useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [changingStatus, setChangingStatus] = useState(false);
  const [loading,setLoading]=useState(true);

  const load = useCallback(async () => {
    try{
      const [tr,ur]=await Promise.all([api.teams(),api.users()]) as [{data:Team[]},{data:User[]}];
      const t=tr.data??[]; setError(""); setTeams(t); setUsers(ur.data??[]);
      const hasUnassigned = canChangeStatus && ur.data?.some(employee => employee.team_id === null);
      setSelected(current => (current === unassigned && hasUnassigned) || t.some(x => String(x.id) === current)
        ? current
        : t[0] ? String(t[0].id) : hasUnassigned ? unassigned : "");
    }catch(e){ setError(e instanceof Error?e.message:"Unable to load teams"); }
    finally{ setLoading(false); }
  }, [canChangeStatus]);
  useEffect(()=>{void Promise.resolve().then(load);},[load]);

  const team=useMemo(()=>teams.find(t=>String(t.id)===selected),[teams,selected]);
  const unassignedMembers = useMemo(() => users.filter(employee => employee.team_id === null), [users]);
  const members=useMemo(()=>selected === unassigned && canChangeStatus ? unassignedMembers
    : users.filter(u=>team&&String(u.team_id)===String(team.id)),[users,team,selected,canChangeStatus,unassignedMembers]);

  async function action(fn:()=>Promise<void>){
    try{setError("");await fn();await load();}
    catch(e){setError(e instanceof Error?e.message:"Request failed");}
  }

  function addTeam(){
    const name=prompt("Team name:")?.trim(); if(!name)return;
    const description=prompt("Team description (optional):")?.trim()||null;
    action(async()=>{await apiRequest("/teams",{method:"POST",body:JSON.stringify({name,description})});});
  }

  function editTeam(t:Team){
    const name=prompt("Team name:",t.name)?.trim(); if(!name)return;
    const description=prompt("Description:",t.description||"")?.trim()||null;
    action(async()=>{await apiRequest(`/teams/${t.id}`,{method:"PATCH",body:JSON.stringify({name,description})});});
  }

  function removeTeam(t:Team){
    if(!confirm(`Delete ${t.name}?`))return;
    action(async()=>{await apiRequest(`/teams/${t.id}`,{method:"DELETE"});});
  }

  function addUser(){
    const full_name=prompt("Full name:")?.trim(); if(!full_name)return;
    const email=prompt("Email:")?.trim(); if(!email)return;
    const password=prompt("Temporary password (minimum 8 characters):")||""; if(password.length<8)return alert("Password must be at least 8 characters");
    const userRole=(prompt("Role: Manager, Coordinator, Team Lead, or Team Member","Team Member")||"Team Member") as Role;
    if(!roles.includes(userRole))return alert("Invalid role");
    const team_id=team ? Number(team.id) : null;
    action(async()=>{await apiRequest("/users",{method:"POST",body:JSON.stringify({full_name,email,password,role:userRole,team_id})});});
  }

  function editUser(u:User){
    const full_name=prompt("Full name:",u.full_name)?.trim(); if(!full_name)return;
    const email=prompt("Email:",u.email)?.trim(); if(!email)return;
    const userRole=(prompt("Role:",u.role)||u.role) as Role; if(!roles.includes(userRole))return alert("Invalid role");
    const teamText=prompt("Team ID (leave blank for no team):",u.team_id?String(u.team_id):"");
    const password=prompt("New password (optional; leave blank to keep current):")||"";
    const body:Record<string,unknown>={full_name,email,role:userRole,team_id:teamText?Number(teamText):null};
    if(password){if(password.length<8)return alert("Password must be at least 8 characters");body.password=password;}
    action(async()=>{await apiRequest(`/users/${u.id}`,{method:"PATCH",body:JSON.stringify(body)});});
  }

  async function changeStatus(employee: User) {
    if (!canChangeStatus || changingStatus) return;
    const active = !employee.is_active;
    const verb = active ? "Activate" : "Deactivate";
    if (!window.confirm(`${verb} ${employee.full_name}?`)) return;

    setChangingStatus(true);
    setError("");
    setStatusMessage("");
    try {
      const { data } = await apiRequest<{ data: User }>(`/users/${employee.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: active }),
      });
      setUsers(current => current.map(member => member.id === employee.id
        ? { ...member, is_active: data.is_active }
        : member));
      setStatusMessage(`${employee.full_name} is now ${data.is_active ? "active" : "inactive"}.`);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to change employee status");
    } finally {
      setChangingStatus(false);
    }
  }

  function removeUser(u:User){
    if(!confirm(`Delete ${u.full_name}?`))return;
    action(async()=>{await apiRequest(`/users/${u.id}`,{method:"DELETE"});});
  }

  if (loading) return <div role="status" className="theme-page min-h-full p-8 text-sm text-[var(--theme-muted)]">Loading teams…</div>;

  return <div className="theme-page min-h-full w-full px-5 pt-5 pb-28 text-[var(--theme-text)] md:px-8 md:pt-8">
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--theme-accent)]">Team Management</p>
        <h1 className="mt-2 text-3xl font-semibold">Teams & Members</h1>
      </div>
      {canManage?<div className="flex gap-2">
        <button onClick={addTeam} className={`flex h-11 items-center gap-2 text-sm ${secondaryButton}`}><Plus size={16}/>Add Team</button>
        <button onClick={addUser} className="theme-gold flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold"><UserPlus size={16}/>Add Member</button>
      </div>:null}
    </div>

    {error?<div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>:null}
    {statusMessage && <div role="status" className="theme-glass mb-5 rounded-xl border p-4 text-sm text-[var(--theme-text)]">{statusMessage}</div>}

    <div className="mb-6 grid gap-4 sm:grid-cols-3">
      <Stat n={teams.length} label="Teams"/><Stat n={users.length} label="Members"/><Stat n={users.filter(u=>u.is_active).length} label="Active members"/>
    </div>

    <div className="grid items-start gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
      <div className="theme-glass rounded-2xl border p-3">
        {teams.map(t=><button key={String(t.id)} aria-pressed={String(t.id) === selected} onClick={()=>setSelected(String(t.id))} className={`${teamButton} ${String(t.id)===selected?"theme-gold border-transparent":"border-transparent hover:border-[var(--theme-border)]"}`}>
          <p className="font-semibold">{t.name}</p>
          <p className="mt-1 text-xs opacity-75">{users.filter(u=>String(u.team_id)===String(t.id)).length} members</p>
        </button>)}
        {canChangeStatus && unassignedMembers.length > 0 && <button type="button" aria-pressed={selected === unassigned} onClick={() => setSelected(unassigned)} className={`${teamButton} ${selected === unassigned ? "theme-gold border-transparent" : "border-transparent hover:border-[var(--theme-border)]"}`}>
          <p className="font-semibold">Unassigned</p>
          <p className="mt-1 text-xs opacity-75">{unassignedMembers.length} members</p>
        </button>}
      </div>

      <div className="theme-glass min-w-0 overflow-hidden rounded-2xl border">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--theme-border)] p-5">
          <div><h2 className="text-xl font-semibold">{selected === unassigned ? "Unassigned" : team?.name || "No team selected"}</h2>{team?.description && <p className="mt-1 text-sm text-[var(--theme-muted)]">{team.description}</p>}</div>
          {canManage&&team?<div className="flex gap-2">
            <button aria-label="Edit team" onClick={()=>editTeam(team)} className={secondaryButton}><Pencil size={15}/></button>
            <button aria-label="Delete team" onClick={()=>removeTeam(team)} className={`${secondaryButton} hover:bg-red-500/15`}><Trash2 size={15}/></button>
          </div>:null}
        </div>

        <div className="divide-y divide-[var(--theme-border)]">
          {members.length===0?<div className="p-8 text-sm text-[var(--theme-muted)]">No members assigned to this team.</div>:null}
          {members.map(u=><div key={String(u.id)} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="flex min-w-0 items-center gap-3"><UserAvatar user={u} /><div className="min-w-0"><p className="font-semibold">{u.full_name}</p><p className="mt-1 break-all text-sm text-[var(--theme-muted)]">{u.email}</p></div></div>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              <div className="mr-1 text-right"><p className="text-xs text-[var(--theme-muted)]">{u.role}</p><p className={`mt-1 inline-block rounded-full border border-[var(--theme-border)] px-2 py-0.5 text-xs ${u.is_active?"bg-emerald-500/10 font-semibold":"text-[var(--theme-muted)]"}`}>{u.is_active?"Active":"Inactive"}</p></div>
              {canChangeStatus && <button type="button" disabled={changingStatus} onClick={() => void changeStatus(u)} className={`${secondaryButton} text-xs disabled:opacity-50`}>
                {u.is_active ? "Deactivate" : "Activate"}
              </button>}
              {canManage?<div className="flex gap-1">
                <button aria-label={`Edit ${u.full_name}`} onClick={()=>editUser(u)} className={secondaryButton}><Pencil size={14}/></button>
                <button aria-label={`Delete ${u.full_name}`} onClick={()=>removeUser(u)} className={`${secondaryButton} hover:bg-red-500/15`}><Trash2 size={14}/></button>
              </div>:null}
            </div>
          </div>)}
        </div>
      </div>
    </div>
  </div>;
}

function Stat({n,label}:{n:number;label:string}){
  return <div className="theme-glass rounded-2xl border p-5"><p className="text-3xl font-semibold tabular-nums">{n}</p><p className="mt-1 text-sm text-[var(--theme-muted)]">{label}</p></div>;
}
