'use client';

import {
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
} from '../../components/ui/primitives';
import {
  apiClient,
  ApiError,
  type PlayerInputDto,
  type PlayerRoleValue,
  type TeamDetailDto,
} from '../../lib/api-client';

const ROLES: PlayerRoleValue[] = ['BAT', 'WK', 'ALL', 'BOWL'];

const DEFAULT_ROLES_BY_ORDER: Array<{ role: PlayerRoleValue; isBowler: boolean }> = [
  { role: 'BAT', isBowler: false },
  { role: 'BAT', isBowler: false },
  { role: 'BAT', isBowler: false },
  { role: 'WK', isBowler: false },
  { role: 'BAT', isBowler: false },
  { role: 'ALL', isBowler: true },
  { role: 'ALL', isBowler: true },
  { role: 'BOWL', isBowler: true },
  { role: 'BOWL', isBowler: true },
  { role: 'BOWL', isBowler: true },
  { role: 'BOWL', isBowler: true },
];

function createBlankSquad(): PlayerInputDto[] {
  return DEFAULT_ROLES_BY_ORDER.map((preset, idx) => ({
    name: '',
    playerRole: preset.role,
    battingOrder: idx + 1,
    isBowler: preset.isBowler,
  }));
}

function playerOptionLabel(player: PlayerInputDto): string {
  const name = player.name.trim() || `Player #${player.battingOrder}`;
  return `${player.battingOrder}. ${name}`;
}

function LeadershipSelects({
  idPrefix,
  players,
  captainBattingOrder,
  viceCaptainBattingOrder,
  onCaptainChange,
  onViceCaptainChange,
}: {
  idPrefix: string;
  players: PlayerInputDto[];
  captainBattingOrder: number;
  viceCaptainBattingOrder: number;
  onCaptainChange: (order: number) => void;
  onViceCaptainChange: (order: number) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label
          htmlFor={`${idPrefix}-captain`}
          className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
        >
          Captain
        </label>
        <select
          id={`${idPrefix}-captain`}
          value={captainBattingOrder}
          onChange={(e) => onCaptainChange(Number(e.target.value))}
          required
          className="mt-1.5 h-9 w-full rounded-md border border-rule bg-panel px-2 text-sm text-ink focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25"
        >
          {players.map((player) => (
            <option key={`c-${player.battingOrder}`} value={player.battingOrder}>
              {playerOptionLabel(player)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label
          htmlFor={`${idPrefix}-vice-captain`}
          className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
        >
          Vice Captain
        </label>
        <select
          id={`${idPrefix}-vice-captain`}
          value={viceCaptainBattingOrder}
          onChange={(e) => onViceCaptainChange(Number(e.target.value))}
          required
          className="mt-1.5 h-9 w-full rounded-md border border-rule bg-panel px-2 text-sm text-ink focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25"
        >
          {players.map((player) => (
            <option key={`vc-${player.battingOrder}`} value={player.battingOrder}>
              {playerOptionLabel(player)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function createSampleSquad(prefix: string): PlayerInputDto[] {
  const clean = prefix.trim() || 'Player';
  const surnames = [
    'Opener',
    'Striker',
    'Anchor',
    'Keeper',
    'Finisher',
    'Allrounder',
    'Spinner',
    'Seamer',
    'Pacer',
    'Express',
    'Deathbowler',
  ];
  return DEFAULT_ROLES_BY_ORDER.map((preset, idx) => ({
    name: `${clean} ${surnames[idx]}`,
    playerRole: preset.role,
    battingOrder: idx + 1,
    isBowler: preset.isBowler,
  }));
}

export function AdminTeamsPanel({
  token,
  teams,
  onTeamsChanged,
}: {
  token: string;
  teams: TeamDetailDto[];
  onTeamsChanged: () => Promise<void>;
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [players, setPlayers] = useState<PlayerInputDto[]>(() => createBlankSquad());
  const [captainBattingOrder, setCaptainBattingOrder] = useState(1);
  const [viceCaptainBattingOrder, setViceCaptainBattingOrder] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editPlayers, setEditPlayers] = useState<PlayerInputDto[]>([]);
  const [editCaptainBattingOrder, setEditCaptainBattingOrder] = useState(1);
  const [editViceCaptainBattingOrder, setEditViceCaptainBattingOrder] = useState(2);

  const bowlerCount = players.filter((p) => p.isBowler).length;
  const leadersDistinct = captainBattingOrder !== viceCaptainBattingOrder;

  const updatePlayerRow = (
    setter: React.Dispatch<React.SetStateAction<PlayerInputDto[]>>,
    index: number,
    patch: Partial<PlayerInputDto>,
  ) => {
    setter((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    );
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      const created = await apiClient.createTeam(token, {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        players,
        captainBattingOrder,
        viceCaptainBattingOrder,
      });
      setFeedback(`Created team ${created.name} (${created.code}) with 11 players.`);
      setCode('');
      setName('');
      setPlayers(createBlankSquad());
      setCaptainBattingOrder(1);
      setViceCaptainBattingOrder(2);
      setShowCreate(false);
      await onTeamsChanged();
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Unable to create team.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEditingSquad = (team: TeamDetailDto) => {
    setError(null);
    setFeedback(null);
    setExpandedTeamId(team.id);
    setEditingTeamId(team.id);
    setEditPlayers(
      team.players.map((p) => ({
        name: p.name,
        playerRole: p.playerRole,
        battingOrder: p.battingOrder,
        isBowler: p.isBowler,
      })),
    );
    setEditCaptainBattingOrder(team.captain?.battingOrder ?? 1);
    setEditViceCaptainBattingOrder(team.viceCaptain?.battingOrder ?? 2);
  };

  const handleSaveSquad = async (teamId: string, teamCode: string) => {
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiClient.updateTeamSquad(teamId, token, {
        players: editPlayers,
        captainBattingOrder: editCaptainBattingOrder,
        viceCaptainBattingOrder: editViceCaptainBattingOrder,
      });
      setFeedback(`Updated playing XI for ${teamCode}.`);
      setEditingTeamId(null);
      await onTeamsChanged();
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Unable to update squad.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && <AlertBanner tone="error" message={error} />}
      {feedback && <AlertBanner tone="success" role="status" message={feedback} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-ink">
            Teams & Playing XIs
          </h2>
          <p className="text-xs text-inkMuted">
            Register new international or franchise teams with 11-player rosters for match scheduling.
          </p>
        </div>
        <Button
          variant={showCreate ? 'secondary' : 'primary'}
          size="sm"
          onClick={() => {
            setShowCreate((prev) => !prev);
            setError(null);
          }}
        >
          {showCreate ? (
            <>
              <X strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Close Form
            </>
          ) : (
            <>
              <Plus strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              New Team & XI
            </>
          )}
        </Button>
      </div>

      {showCreate && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-recessed/60 px-4 py-3 sm:px-5">
            <div>
              <h3 className="font-display text-base font-bold tracking-tight text-ink">
                Create New Team & Playing XI
              </h3>
              <p className="text-xs text-inkMuted">
                Provide a unique team code, team name, 11 players (minimum 2 bowlers), and choose Captain and Vice Captain.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setPlayers(createSampleSquad(code.trim().toUpperCase() || name.trim() || 'XI'))
              }
            >
              <Sparkles strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
              Quick-Fill Sample XI
            </Button>
          </div>

          <form onSubmit={handleCreateTeam} className="space-y-5 p-4 sm:p-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="team-code"
                  className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                >
                  Team Code
                </label>
                <div className="mt-1.5">
                  <Input
                    id="team-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="ENG"
                    maxLength={10}
                    required
                    className="font-mono uppercase"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="team-name"
                  className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                >
                  Team Name
                </label>
                <div className="mt-1.5">
                  <Input
                    id="team-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="England"
                    maxLength={100}
                    required
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                  Playing XI Roster (Batting Order 1–11)
                </span>
                <Badge tone={bowlerCount >= 2 ? 'live' : 'red'}>
                  Bowlers: {bowlerCount} (min 2)
                </Badge>
              </div>

              <div className="overflow-x-auto rounded-md border border-rule">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-rule bg-paper font-mono text-[10px] uppercase tracking-[0.08em] text-inkMuted">
                    <tr>
                      <th className="w-12 px-3 py-2">#</th>
                      <th className="px-3 py-2">Player Name</th>
                      <th className="w-28 px-3 py-2">Role</th>
                      <th className="w-24 px-3 py-2 text-center">Bowler</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule bg-panel">
                    {players.map((player, index) => (
                      <tr key={player.battingOrder}>
                        <td className="telemetry-num px-3 py-2 font-mono font-bold text-inkMuted">
                          {player.battingOrder}
                        </td>
                        <td className="px-3 py-1.5">
                          <Input
                            aria-label={`Player ${player.battingOrder} name`}
                            value={player.name}
                            onChange={(e) =>
                              updatePlayerRow(setPlayers, index, { name: e.target.value })
                            }
                            placeholder={`Player #${player.battingOrder}`}
                            required
                            className="h-8 py-1 text-xs"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <select
                            aria-label={`Player ${player.battingOrder} role`}
                            value={player.playerRole}
                            onChange={(e) => {
                              const nextRole = e.target.value as PlayerRoleValue;
                              updatePlayerRow(setPlayers, index, {
                                playerRole: nextRole,
                                isBowler:
                                  nextRole === 'BOWL' || nextRole === 'ALL'
                                    ? true
                                    : player.isBowler,
                              });
                            }}
                            className="h-8 w-full rounded-md border border-rule bg-panel px-2 font-mono text-xs text-ink focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25"
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-1.5 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Player ${player.battingOrder} is bowler`}
                            checked={player.isBowler}
                            onChange={(e) =>
                              updatePlayerRow(setPlayers, index, { isBowler: e.target.checked })
                            }
                            className="h-4 w-4 accent-pavilion"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <LeadershipSelects
              idPrefix="create-team"
              players={players}
              captainBattingOrder={captainBattingOrder}
              viceCaptainBattingOrder={viceCaptainBattingOrder}
              onCaptainChange={setCaptainBattingOrder}
              onViceCaptainChange={setViceCaptainBattingOrder}
            />
            {!leadersDistinct && (
              <AlertBanner
                tone="error"
                message="Captain and Vice Captain must be different players."
              />
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowCreate(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                loading={submitting}
                disabled={bowlerCount < 2 || !leadersDistinct}
              >
                Save Team & XI
              </Button>
            </div>
          </form>
        </Card>
      )}

      {teams.length === 0 ? (
        <EmptyState
          kicker="Squad Registry"
          title="No teams registered yet"
          description="Create at least two teams with 11 players each to schedule and simulate new matches."
        />
      ) : (
        <div className="space-y-3">
          {teams.map((team) => {
            const isExpanded = expandedTeamId === team.id;
            const isEditing = editingTeamId === team.id;
            const editBowlers = editPlayers.filter((p) => p.isBowler).length;
            const editLeadersDistinct = editCaptainBattingOrder !== editViceCaptainBattingOrder;

            return (
              <Card key={team.id} className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-9 w-12 items-center justify-center rounded-md border border-rule bg-paper font-mono text-xs font-extrabold tracking-wider text-ink">
                      {team.code}
                    </span>
                    <div>
                      <h3 className="font-display text-base font-bold tracking-tight text-ink">
                        {team.name}
                      </h3>
                      <p className="font-mono text-[11px] text-inkMuted">
                        {team.playerCount} players · {team.bowlerCount} bowlers
                      </p>
                      <p className="text-[11px] text-inkMuted">
                        C {team.captain?.name ?? 'TBC'} · VC {team.viceCaptain?.name ?? 'TBC'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        isEditing ? setEditingTeamId(null) : startEditingSquad(team)
                      }
                    >
                      <Pencil strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
                      {isEditing ? 'Cancel Edit' : 'Edit XI'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setExpandedTeamId((prev) => (prev === team.id ? null : team.id))
                      }
                    >
                      {isExpanded ? (
                        <>
                          Hide Squad
                          <ChevronUp strokeWidth={1.5} className="h-[14px] w-[14px]" />
                        </>
                      ) : (
                        <>
                          View Squad
                          <ChevronDown strokeWidth={1.5} className="h-[14px] w-[14px]" />
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-rule bg-paper/50 p-4 sm:px-5">
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                            Editing Playing XI — {team.code}
                          </span>
                          <Badge tone={editBowlers >= 2 ? 'live' : 'red'}>
                            Bowlers: {editBowlers} (min 2)
                          </Badge>
                        </div>
                        <div className="overflow-x-auto rounded-md border border-rule bg-panel">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-rule bg-paper font-mono text-[10px] uppercase tracking-[0.08em] text-inkMuted">
                              <tr>
                                <th className="w-12 px-3 py-2">#</th>
                                <th className="px-3 py-2">Player Name</th>
                                <th className="w-28 px-3 py-2">Role</th>
                                <th className="w-24 px-3 py-2 text-center">Bowler</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                              {editPlayers.map((player, index) => (
                                <tr key={player.battingOrder}>
                                  <td className="telemetry-num px-3 py-2 font-mono font-bold text-inkMuted">
                                    {player.battingOrder}
                                  </td>
                                  <td className="px-3 py-1.5">
                                    <Input
                                      value={player.name}
                                      onChange={(e) =>
                                        updatePlayerRow(setEditPlayers, index, {
                                          name: e.target.value,
                                        })
                                      }
                                      className="h-8 py-1 text-xs"
                                    />
                                  </td>
                                  <td className="px-3 py-1.5">
                                    <select
                                      value={player.playerRole}
                                      onChange={(e) =>
                                        updatePlayerRow(setEditPlayers, index, {
                                          playerRole: e.target.value as PlayerRoleValue,
                                        })
                                      }
                                      className="h-8 w-full rounded-md border border-rule bg-panel px-2 font-mono text-xs text-ink"
                                    >
                                      {ROLES.map((r) => (
                                        <option key={r} value={r}>
                                          {r}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-3 py-1.5 text-center">
                                    <input
                                      type="checkbox"
                                      checked={player.isBowler}
                                      onChange={(e) =>
                                        updatePlayerRow(setEditPlayers, index, {
                                          isBowler: e.target.checked,
                                        })
                                      }
                                      className="h-4 w-4 accent-pavilion"
                                    />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <LeadershipSelects
                          idPrefix={`edit-team-${team.id}`}
                          players={editPlayers}
                          captainBattingOrder={editCaptainBattingOrder}
                          viceCaptainBattingOrder={editViceCaptainBattingOrder}
                          onCaptainChange={setEditCaptainBattingOrder}
                          onViceCaptainChange={setEditViceCaptainBattingOrder}
                        />
                        {!editLeadersDistinct && (
                          <AlertBanner
                            tone="error"
                            message="Captain and Vice Captain must be different players."
                          />
                        )}
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingTeamId(null)}
                            disabled={submitting}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            loading={submitting}
                            disabled={editBowlers < 2 || !editLeadersDistinct}
                            onClick={() => void handleSaveSquad(team.id, team.code)}
                          >
                            Save Squad
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                        {team.players.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between rounded-md border border-rule bg-panel px-3 py-2 text-xs"
                          >
                            <span className="truncate font-medium text-ink">
                              <span className="telemetry-num mr-2 font-mono text-inkMuted">
                                {p.battingOrder}.
                              </span>
                              {p.name}
                            </span>
                            <span className="ml-2 shrink-0 font-mono text-[10px] font-semibold uppercase text-inkMuted">
                              {p.playerRole}
                              {p.isCaptain ? ' · C' : ''}
                              {p.isViceCaptain ? ' · VC' : ''}
                              {p.isBowler ? ' · BOWL' : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
