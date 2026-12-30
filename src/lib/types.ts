import type { AppId } from '../../shared/apps.js';
import type { Business, ClientContact } from '../../shared/deals.js';
import type { SourceId } from '../../shared/metrics.js';
import type { TaskStage } from '../../shared/tasks.js';
import type { WebsiteReport } from '../../shared/website.js';

export interface Client extends Partial<ClientContact> { id: string; name: string; industry: string; website: string; status: 'onboarding' | 'active' | 'paused' | 'ended'; contract: string; monthly_value: number; services: string[]; brief: string; notes: string; created_at: string }
export interface Goal { id: string; client_id: string; source: string; metric: string; target: number }
export interface Lead { id: string; name: string; company: string; email: string; phone: string; website: string; city?: string; source_url?: string; task_id?: string | null; interest: string; stage: 'new' | 'contacted' | 'proposal' | 'won' | 'lost'; value: number; score: number | null; score_reason: string; notes: string; created_at: string }
export interface Task { id: string; client_id: string | null; title: string; details: string; agent_id: string | null; status: TaskStage; priority: 'low' | 'medium' | 'high'; due_date: string | null; done_at?: string | null; created_by: string; created_at: string; claude_asked_at?: string | null; claude_taken?: boolean }
export interface AgentSetting { agent_id: string; enabled: boolean; schedule: 'off' | 'daily' | 'weekly'; instructions: string; name: string; avatar: string; ai: 'gemini' | 'claude' }
export interface Skill { id: string; agent_id: string; title: string; content: string; enabled: boolean; created_at: string }
export interface Job { id: string; task_id?: string | null; agent_id: string; client_id: string | null; instruction: string; trigger: string; status: 'queued' | 'running' | 'done' | 'failed'; result: string; error: string; steps?: { at: string; text: string }[]; review_score?: number | null; review_note?: string; created_at: string; finished_at: string | null }
export interface WorkItem { id: string; agent_id: string; client_id: string | null; lead_id: string | null; category: string; title: string; summary: string; content: string; impact: number; effort: number; status: 'pending' | 'approved' | 'applied' | 'rejected'; feedback: string; decided_at: string | null; created_at: string }
export interface Settings extends Partial<Business> { id: boolean; currency: string; timezone: string; daily_ai_requests: number; daily_claude_requests: number; schedules_enabled: boolean; house_rules: string; working_app?: AppId | null }
export interface Conversation { id: string; title: string; created_at: string }
export interface Message { id: string; conversation_id: string; role: 'user' | 'assistant'; content: string; created_at: string }
export interface Connection { id: string; provider: 'google' | 'clarity'; label: string; status: 'connected' | 'needs_reconnect'; created_at: string }
export interface ClientSource { id: string; client_id: string; connection_id: string; source: SourceId; external_name: string; last_synced_at: string | null; last_error: string }
export interface WebsiteCheck { client_id: string; captured_at: string; payload: WebsiteReport }
export interface AuditRow { id: number; at: string; action: string; entity: string; detail: string }
