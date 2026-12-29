import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  buildDynSecDeleteUserCommands,
  buildDynSecListClientsCommands,
  buildDynSecUpsertUserCommands,
  DYNSEC_SERVICE_CLIENT_AUTH_HELPER,
  extractFatalDynSecErrors,
  isValidUsername,
} from '../../lib/auth/dynsec';
import {
  buildDynamicSecurityRoleAcls,
  resolveUserAllowedDevices,
} from '../../lib/auth/rbac';
import { adminResetUserTotp } from '../../lib/auth/totpService';
import { isResidentOrRoommateDevice } from '../../lib/fhem/dashboard';
import { compareRoomNames } from '../../lib/fhem/normalizer';
import { mqttService } from '../../lib/mqtt/mqttService';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type {
  UpsertUserInput,
  UserAccessProfile,
  UserRole,
} from '../../types/auth';

export function UserManagementView() {
  const authMode = useAuthStore((s) => s.authMode);
  const session = useAuthStore((s) => s.session);
  const users = useAuthStore((s) => s.users);
  const dynSecStatus = useAuthStore((s) => s.dynSecStatus);
  const dynSecMessage = useAuthStore((s) => s.dynSecMessage);
  const upsertLocalUser = useAuthStore((s) => s.upsertLocalUser);
  const removeLocalUser = useAuthStore((s) => s.removeLocalUser);
  const clearUserTotpLocally = useAuthStore((s) => s.clearUserTotpLocally);
  const setDynSecStatus = useAuthStore((s) => s.setDynSecStatus);

  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const visibleDeviceIds = useDeviceStore((s) => s.visibleDeviceIds);
  const rooms = useDeviceStore((s) => s.rooms);
  const roomIndex = useDeviceStore((s) => s.roomIndex);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);
  const mqttStatus = useDeviceStore((s) => s.mqttStatus);

  const topicPrefix = useSettingsStore((s) => s.mqttTopicPrefix);
  const stateSetStyle = useSettingsStore((s) => s.mqttStateSetStyle);
  const mqttPassword = useSettingsStore((s) => s.mqttPassword);
  const totpRequiredGlobally = useSettingsStore((s) => s.totpRequiredGlobally);
  const hiddenRooms = useSettingsStore((s) => s.hiddenRooms);
  const hiddenDevices = useSettingsStore((s) => s.hiddenDevices);
  const widgetTypeOverrides = useSettingsStore((s) => s.widgetTypeOverrides);
  const sensorKindOverrides = useSettingsStore((s) => s.sensorKindOverrides);
  const roomOverrides = useSettingsStore((s) => s.roomOverrides);
  const aliasOverrides = useSettingsStore((s) => s.aliasOverrides);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccessProfile | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<string | null>(null);
  const [confirmResetTotpUser, setConfirmResetTotpUser] = useState<string | null>(
    null
  );

  const isLiveDynSec =
    dataSourceMode === 'live' &&
    authMode === 'dynamic_security' &&
    mqttStatus === 'connected';

  // Read from store snapshot keyed ONLY on structural indices (never live MQTT readings)
  // so incoming FHEM telemetry never re-renders UserManagementView or resets form inputs.
  const deviceLabelMap = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    const labels: Record<string, string> = {};
    for (const id of deviceIds) {
      const dev = devicesMap[id];
      if (dev) {
        labels[id] = aliasOverrides[dev.name] || dev.alias;
      }
    }
    return labels;
  }, [deviceIds, aliasOverrides]);

  const roommateCandidates = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    return visibleDeviceIds
      .map((id) => devicesMap[id])
      .filter((d): d is NonNullable<typeof d> =>
        Boolean(d && isResidentOrRoommateDevice(d, widgetTypeOverrides))
      )
      .sort((a, b) =>
        a.alias.localeCompare(b.alias, undefined, { sensitivity: 'base' })
      );
  }, [visibleDeviceIds, widgetTypeOverrides]);

  const allVisibleDevices = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    return visibleDeviceIds
      .map((id) => devicesMap[id])
      .filter((d): d is NonNullable<typeof d> => Boolean(d))
      .sort((a, b) => {
        const aliasA = aliasOverrides[a.name] || a.alias;
        const aliasB = aliasOverrides[b.name] || b.alias;
        return aliasA.localeCompare(aliasB, undefined, { sensitivity: 'base' });
      });
  }, [visibleDeviceIds, aliasOverrides]);

  const enabledAdminCount = useMemo(
    () => users.filter((u) => u.role === 'Admin' && u.enabled).length,
    [users]
  );

  const handleSyncFromBroker = async () => {
    if (!isLiveDynSec) return;
    setDynSecStatus('syncing', 'Querying Mosquitto $CONTROL/dynamic-security/v1…');
    try {
      const response = await mqttService.sendDynSecCommands(
        buildDynSecListClientsCommands()
      );
      const listResp = response.responses.find((r) => r.command === 'listClients');
      if (listResp?.error) {
        setDynSecStatus('error', listResp.error);
        return;
      }
      const clients = Array.isArray(listResp?.data?.clients)
        ? (listResp.data.clients as Array<{
            username?: string;
            textname?: string;
            disabled?: boolean;
            groups?: Array<{ groupname?: string }>;
            roles?: Array<{ rolename?: string }>;
          }>)
        : [];

      let imported = 0;
      for (const c of clients) {
        const uname = (c.username || '').trim();
        const lower = uname.toLowerCase();
        if (
          !uname ||
          lower === 'fhem' ||
          lower === DYNSEC_SERVICE_CLIENT_AUTH_HELPER
        ) {
          continue;
        }
        const existing = useAuthStore
          .getState()
          .users.find((u) => u.username.toLowerCase() === uname.toLowerCase());
        const groups = (c.groups ?? []).map((g) => (g.groupname || '').toLowerCase());
        const roles = (c.roles ?? []).map((r) => (r.rolename || '').toLowerCase());
        const isBrokerAdmin =
          groups.includes('admin') ||
          roles.includes('homepulse-admin') ||
          roles.includes('dynsec-admin');

        upsertLocalUser(
          {
            username: uname,
            displayName: existing?.displayName || c.textname || uname,
            role: isBrokerAdmin ? 'Admin' : 'User',
            enabled: !c.disabled,
            roommateDevice: existing?.roommateDevice || '',
            assignedRooms: existing?.assignedRooms ?? [],
            assignedDevices: existing?.assignedDevices ?? [],
            allowRoomList: existing?.allowRoomList ?? false,
          },
          false
        );
        imported += 1;
      }

      setDynSecStatus(
        'synced',
        `Synchronized ${imported} Mosquitto Dynamic Security account${imported === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setDynSecStatus(
        'error',
        err instanceof Error ? err.message : 'Failed to query Mosquitto Dynamic Security.'
      );
    }
  };

  const handleSaveUser = async (input: UpsertUserInput, isNew: boolean) => {
    const isDemo = dataSourceMode === 'demo' || Boolean(session?.isDemo);
    const savedProfile = upsertLocalUser(input, isDemo);

    const scope = resolveUserAllowedDevices({
      profile: savedProfile,
      devices: useDeviceStore.getState().devices,
      visibleDeviceIds,
      hiddenRooms,
      hiddenDevices,
      widgetTypeOverrides,
      sensorKindOverrides,
      roomOverrides,
      aliasOverrides,
    });

    const acls = buildDynamicSecurityRoleAcls({
      profile: savedProfile,
      topicPrefix,
      stateSetStyle,
      controllableDeviceNames: scope.controllableDeviceIds,
      readableDeviceNames: scope.mqttReadableDeviceIds,
    });

    if (isLiveDynSec) {
      setDynSecStatus(
        'syncing',
        `Updating Mosquitto Dynamic Security ACLs for "${savedProfile.username}"…`
      );
      try {
        const commands = buildDynSecUpsertUserCommands({
          input,
          isNew,
          acls,
        });
        const resp = await mqttService.sendDynSecCommands(commands);
        const fatalErrors = extractFatalDynSecErrors(resp);
        if (fatalErrors.length > 0) {
          setDynSecStatus('error', fatalErrors.join(' | '));
        } else {
          mqttService.publishUserProfiles(useAuthStore.getState().users);
          setDynSecStatus(
            'synced',
            `Applied ${acls.length} runtime ACL rules for "${savedProfile.username}" via $CONTROL/dynamic-security/v1.`
          );
        }
      } catch (err) {
        setDynSecStatus(
          'error',
          err instanceof Error
            ? err.message
            : 'Failed to apply Mosquitto Dynamic Security update.'
        );
      }
    } else if (!isDemo && mqttStatus === 'connected') {
      mqttService.publishUserProfiles(useAuthStore.getState().users);
      setDynSecStatus(
        'synced',
        `Saved user profile "${savedProfile.username}" to retained MQTT directory (${authMode === 'oidc' ? 'OIDC mode' : 'profile sync'}).`
      );
    } else {
      setDynSecStatus(
        'synced',
        `Updated demo user "${savedProfile.username}" (${acls.length} ACL rules simulated).`
      );
    }
  };

  const handleResetUserTotp = async (targetUsername: string) => {
    const isDemo = dataSourceMode === 'demo' || Boolean(session?.isDemo);
    setConfirmResetTotpUser(null);
    setDynSecStatus('syncing', `Resetting 2FA enrollment for "${targetUsername}"…`);
    try {
      await adminResetUserTotp({
        adminUsername: session?.username || '',
        adminPassword: mqttPassword,
        targetUsername,
        isDemo,
      });
      clearUserTotpLocally(targetUsername, isDemo);
      if (!isDemo && mqttStatus === 'connected') {
        mqttService.publishUserProfiles(useAuthStore.getState().users);
      }
      setDynSecStatus(
        'synced',
        `Cleared 2FA (TOTP) enrollment for "${targetUsername}".${
          totpRequiredGlobally
            ? ' They will be prompted to enroll a new authenticator app on next sign-in.'
            : ''
        }`
      );
    } catch (err) {
      setDynSecStatus(
        'error',
        err instanceof Error ? err.message : 'Failed to reset user 2FA.'
      );
    }
  };

  const handleDeleteUser = async (username: string) => {
    const isDemo = dataSourceMode === 'demo' || Boolean(session?.isDemo);
    removeLocalUser(username, isDemo);
    setConfirmDeleteUser(null);

    if (isLiveDynSec) {
      setDynSecStatus('syncing', `Removing "${username}" from Mosquitto Dynamic Security…`);
      try {
        const resp = await mqttService.sendDynSecCommands(
          buildDynSecDeleteUserCommands(username)
        );
        const fatalErrors = extractFatalDynSecErrors(resp);
        if (fatalErrors.length > 0) {
          setDynSecStatus('error', fatalErrors.join(' | '));
        } else {
          mqttService.publishUserProfiles(
            useAuthStore.getState().users,
            username
          );
          setDynSecStatus(
            'synced',
            `Removed client & ACL role for "${username}" on Mosquitto.`
          );
        }
      } catch (err) {
        setDynSecStatus(
          'error',
          err instanceof Error ? err.message : 'Failed to delete DynSec client.'
        );
      }
    } else if (!isDemo && mqttStatus === 'connected') {
      mqttService.publishUserProfiles(useAuthStore.getState().users, username);
    }
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">User Management &amp; RBAC</h1>
          <p className="page-subtitle">
            Manage <code className="mono">Admin</code> and restricted{' '}
            <code className="mono">User</code> accounts, room/device assignments, and
            runtime Mosquitto ACLs without restarting the broker.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="pill pill-accent">
            <KeyRound size={12} />
            {authMode === 'oidc'
              ? 'OIDC / Keycloak'
              : 'Dynamic Security ($CONTROL)'}
          </span>
          {isLiveDynSec && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={dynSecStatus === 'syncing'}
              onClick={() => void handleSyncFromBroker()}
              title="Fetch client accounts directly from Mosquitto $CONTROL/dynamic-security/v1"
            >
              <RefreshCw
                size={13}
                className={dynSecStatus === 'syncing' ? 'spin' : ''}
              />
              Sync Broker
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              setEditingUser(null);
              setEditorOpen(true);
            }}
          >
            <Plus size={14} />
            New User
          </button>
        </div>
      </div>

      {dynSecMessage && (
        <div
          className={`banner ${dynSecStatus === 'error' ? 'banner-error' : 'banner-demo'}`}
          role={dynSecStatus === 'error' ? 'alert' : 'status'}
        >
          <div className="banner-left">
            {dynSecStatus === 'error' ? (
              <AlertCircle size={16} color="var(--accent-rose)" />
            ) : (
              <Check size={16} color="var(--accent-emerald)" />
            )}
            <span>{dynSecMessage}</span>
          </div>
        </div>
      )}

      {authMode === 'oidc' && (
        <div className="panel" style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          <strong style={{ color: 'var(--text-primary)' }}>OIDC / Keycloak Mode active:</strong>{' '}
          Passwords and <code className="mono">Admin</code>/<code className="mono">User</code>{' '}
          group memberships are managed in Keycloak. Use the profiles below to assign each OIDC
          username&apos;s <code className="mono">roommate</code> widget, rooms, extra devices, and
          optional room list navigation (or supply <code className="mono">homepulse_roommate</code>,{' '}
          <code className="mono">homepulse_rooms</code>,{' '}
          <code className="mono">homepulse_devices</code>, and{' '}
          <code className="mono">homepulse_allow_room_list</code> JWT claims directly).
        </div>
      )}

      <div className="user-cards-grid">
        {users.map((u) => {
          const isCurrentUser =
            session?.username.toLowerCase() === u.username.toLowerCase();
          const isLastAdmin =
            u.role === 'Admin' && u.enabled && enabledAdminCount <= 1;
          const roommateLabel = u.roommateDevice
            ? deviceLabelMap[u.roommateDevice] || u.roommateDevice
            : '';

          return (
            <article key={u.username} className="panel user-mgmt-card">
              <div className="user-mgmt-head">
                <div className="user-mgmt-identity">
                  <div
                    className={`user-avatar ${u.role === 'Admin' ? 'is-admin' : 'is-user'}`}
                  >
                    {u.role === 'Admin' ? <Shield size={16} /> : <User size={16} />}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="user-mgmt-name">
                      {u.displayName}
                      {isCurrentUser && (
                        <span className="mini-tag tone-accent" style={{ marginLeft: 6 }}>
                          you
                        </span>
                      )}
                    </div>
                    <div className="mono user-mgmt-handle">@{u.username}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <span
                    className={`pill ${u.role === 'Admin' ? 'pill-accent' : 'pill-good'}`}
                    style={{ padding: '2px 8px', fontSize: 11 }}
                  >
                    {u.role}
                  </span>
                  {u.totpEnabled && authMode === 'dynamic_security' && (
                    <span
                      className="pill pill-good"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      title="TOTP two-factor authentication is active for this account"
                    >
                      <ShieldCheck size={11} />
                      2FA Active
                    </span>
                  )}
                  {!u.totpEnabled &&
                    totpRequiredGlobally &&
                    authMode === 'dynamic_security' && (
                      <span
                        className="pill pill-warn"
                        style={{ padding: '2px 8px', fontSize: 11 }}
                        title="Global 2FA is enforced — user will set up 2FA on next login"
                      >
                        <ShieldOff size={11} />
                        2FA Pending
                      </span>
                    )}
                  {u.mustChangePassword && authMode === 'dynamic_security' && (
                    <span
                      className="pill pill-warn"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      title="User must set a new password upon next sign-in"
                    >
                      <KeyRound size={11} />
                      Password change required
                    </span>
                  )}
                  {!u.enabled && (
                    <span
                      className="pill pill-critical"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                    >
                      Disabled
                    </span>
                  )}
                </div>
              </div>

              {u.role === 'Admin' ? (
                <div className="user-mgmt-scope-note">
                  Full access to all rooms, categories, search, plots, device
                  property editing, settings, and{' '}
                  <code className="mono">$CONTROL/dynamic-security/v1</code>.
                </div>
              ) : (
                <div className="user-mgmt-assignments">
                  <div className="user-assign-row">
                    <span className="user-assign-label">Roommate widget</span>
                    <span className="user-assign-val">
                      {roommateLabel ? (
                        <span className="pill pill-good" style={{ padding: '1px 8px', fontSize: 11 }}>
                          <UserCheck size={11} />
                          {roommateLabel}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>None assigned</span>
                      )}
                    </span>
                  </div>

                  <div className="user-assign-row">
                    <span className="user-assign-label">Room list</span>
                    <span className="user-assign-val">
                      {u.allowRoomList ? (
                        <span className="pill pill-accent" style={{ padding: '1px 8px', fontSize: 11 }}>
                          Enabled (assigned rooms)
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>Home Dashboard only</span>
                      )}
                    </span>
                  </div>

                  <div className="user-assign-row">
                    <span className="user-assign-label">Assigned rooms</span>
                    <div className="user-assign-chips">
                      {u.assignedRooms.length > 0 ? (
                        [...u.assignedRooms].sort(compareRoomNames).map((r) => (
                          <span key={r} className="mini-tag">
                            {r}
                          </span>
                        ))
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          None
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="user-assign-row">
                    <span className="user-assign-label">Extra devices</span>
                    <div className="user-assign-chips">
                      {u.assignedDevices.length > 0 ? (
                        u.assignedDevices.map((d) => (
                          <span key={d} className="mini-tag mono">
                            {deviceLabelMap[d] || d}
                          </span>
                        ))
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          None
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="user-mgmt-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setEditingUser(u);
                    setEditorOpen(true);
                  }}
                >
                  <Pencil size={12} />
                  Edit Access
                </button>
                {u.totpEnabled && authMode === 'dynamic_security' && (
                  confirmResetTotpUser === u.username ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => void handleResetUserTotp(u.username)}
                      >
                        Confirm Reset 2FA
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setConfirmResetTotpUser(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      title={`Reset 2FA (TOTP) enrollment for ${u.username}`}
                      onClick={() => setConfirmResetTotpUser(u.username)}
                    >
                      <ShieldOff size={12} />
                      Reset 2FA
                    </button>
                  )
                )}
                {confirmDeleteUser === u.username ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => void handleDeleteUser(u.username)}
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setConfirmDeleteUser(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={isCurrentUser || isLastAdmin}
                    title={
                      isCurrentUser
                        ? 'You cannot delete your active session account'
                        : isLastAdmin
                          ? 'At least one enabled Admin must remain'
                          : `Delete user ${u.username}`
                    }
                    onClick={() => setConfirmDeleteUser(u.username)}
                  >
                    <Trash2 size={12} />
                    Delete
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <UserEditorModal
        open={editorOpen}
        initialUser={editingUser}
        isLiveDynSec={isLiveDynSec}
        authMode={authMode}
        existingUsernames={users.map((u) => u.username.toLowerCase())}
        rooms={rooms}
        roomIndex={roomIndex}
        roommateCandidates={roommateCandidates}
        allVisibleDevices={allVisibleDevices}
        aliasOverrides={aliasOverrides}
        topicPrefix={topicPrefix}
        onSave={(input, isNew) => void handleSaveUser(input, isNew)}
        onClose={() => setEditorOpen(false)}
      />
    </section>
  );
}

interface UserEditorModalProps {
  open: boolean;
  initialUser: UserAccessProfile | null;
  isLiveDynSec: boolean;
  authMode: 'dynamic_security' | 'oidc';
  existingUsernames: string[];
  rooms: string[];
  roomIndex: Record<string, string[]>;
  roommateCandidates: Array<{ name: string; alias: string; type: string }>;
  allVisibleDevices: Array<{
    name: string;
    alias: string;
    rooms: string[];
    widgetType: string;
  }>;
  aliasOverrides: Record<string, string>;
  topicPrefix: string;
  onSave: (input: UpsertUserInput, isNew: boolean) => void;
  onClose: () => void;
}

function UserEditorModal({
  open,
  initialUser,
  isLiveDynSec,
  authMode,
  existingUsernames,
  rooms,
  roomIndex,
  roommateCandidates,
  allVisibleDevices,
  aliasOverrides,
  topicPrefix,
  onSave,
  onClose,
}: UserEditorModalProps) {
  const isNew = initialUser === null;
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('User');
  const [enabled, setEnabled] = useState(true);
  const [roommateDevice, setRoommateDevice] = useState('');
  const [assignedRooms, setAssignedRooms] = useState<string[]>([]);
  const [assignedDevices, setAssignedDevices] = useState<string[]>([]);
  const [allowRoomList, setAllowRoomList] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [deviceFilter, setDeviceFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const initSessionKeyRef = useRef<string | null>(null);

  // Initialize form fields strictly once when the modal opens (or switches target user),
  // never on background MQTT device updates or re-renders while the user is typing.
  const targetUserKey = initialUser ? initialUser.username : '__new__';
  useEffect(() => {
    if (!open) {
      initSessionKeyRef.current = null;
      return;
    }
    if (initSessionKeyRef.current === targetUserKey) return;
    initSessionKeyRef.current = targetUserKey;

    setError(null);
    setPassword('');
    setDeviceFilter('');
    if (initialUser) {
      setUsername(initialUser.username);
      setDisplayName(initialUser.displayName);
      setRole(initialUser.role);
      setEnabled(initialUser.enabled);
      setRoommateDevice(initialUser.roommateDevice);
      setAssignedRooms([...initialUser.assignedRooms]);
      setAssignedDevices([...initialUser.assignedDevices]);
      setAllowRoomList(Boolean(initialUser.allowRoomList));
      setMustChangePassword(Boolean(initialUser.mustChangePassword));
    } else {
      setUsername('');
      setDisplayName('');
      setRole('User');
      setEnabled(true);
      setRoommateDevice(roommateCandidates[0]?.name ?? '');
      setAssignedRooms([]);
      setAssignedDevices([]);
      setAllowRoomList(false);
      setMustChangePassword(authMode === 'dynamic_security');
    }
  }, [open, targetUserKey, initialUser, roommateCandidates, authMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredDevices = useMemo(() => {
    const q = deviceFilter.trim().toLowerCase();
    return allVisibleDevices.filter((d) => {
      if (!q) return true;
      const effAlias = aliasOverrides[d.name] || d.alias;
      return (
        effAlias.toLowerCase().includes(q) ||
        d.name.toLowerCase().includes(q) ||
        d.rooms.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [allVisibleDevices, aliasOverrides, deviceFilter]);

  const aclPreview = useMemo(() => {
    const draftProfile: UserAccessProfile = {
      username: username.trim() || 'user',
      displayName: displayName.trim() || username.trim() || 'User',
      role,
      enabled,
      roommateDevice,
      assignedRooms,
      assignedDevices,
      allowRoomList,
      mustChangePassword,
      updatedAt: 0,
    };
    const devState = useDeviceStore.getState();
    const setState = useSettingsStore.getState();
    const scope = resolveUserAllowedDevices({
      profile: draftProfile,
      devices: devState.devices,
      visibleDeviceIds: devState.visibleDeviceIds,
      hiddenRooms: setState.hiddenRooms,
      hiddenDevices: setState.hiddenDevices,
      widgetTypeOverrides: setState.widgetTypeOverrides,
      sensorKindOverrides: setState.sensorKindOverrides,
      roomOverrides: setState.roomOverrides,
      aliasOverrides,
    });
    return buildDynamicSecurityRoleAcls({
      profile: draftProfile,
      topicPrefix,
      controllableDeviceNames: scope.controllableDeviceIds,
      readableDeviceNames: scope.mqttReadableDeviceIds,
    });
  }, [
    username,
    displayName,
    role,
    enabled,
    roommateDevice,
    assignedRooms,
    assignedDevices,
    allowRoomList,
    mustChangePassword,
    aliasOverrides,
    topicPrefix,
  ]);

  if (!open) return null;

  const toggleRoom = (roomName: string) => {
    setAssignedRooms((prev) => {
      const lower = roomName.toLowerCase();
      return prev.some((r) => r.toLowerCase() === lower)
        ? prev.filter((r) => r.toLowerCase() !== lower)
        : [...prev, roomName];
    });
  };

  const toggleDevice = (devName: string) => {
    setAssignedDevices((prev) => {
      const lower = devName.toLowerCase();
      return prev.some((d) => d.toLowerCase() === lower)
        ? prev.filter((d) => d.toLowerCase() !== lower)
        : [...prev, devName];
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!isValidUsername(cleanUser)) {
      setError(
        'Username must be 2–48 characters using letters, digits, dots, underscores, or hyphens.'
      );
      return;
    }
    if (isNew && existingUsernames.includes(cleanUser.toLowerCase())) {
      setError(`User "${cleanUser}" already exists.`);
      return;
    }
    if (isNew && isLiveDynSec && password.length < 6) {
      setError('Password must be at least 6 characters for Mosquitto Dynamic Security.');
      return;
    }

    onSave(
      {
        username: cleanUser,
        displayName: displayName.trim() || cleanUser,
        password: password || undefined,
        role,
        enabled,
        roommateDevice: role === 'User' ? roommateDevice : '',
        assignedRooms:
          role === 'User' ? [...assignedRooms].sort(compareRoomNames) : [],
        assignedDevices: role === 'User' ? assignedDevices : [],
        allowRoomList: role === 'User' ? allowRoomList : false,
        mustChangePassword:
          authMode === 'dynamic_security' ? mustChangePassword : false,
      },
      isNew
    );
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-editor-title"
      onClick={onClose}
    >
      <div
        className="modal-card plot-editor-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2
              id="user-editor-title"
              style={{
                margin: 0,
                fontSize: 17,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Users size={17} color="var(--accent-sky)" />
              {isNew ? 'Create HomePulse User' : `Edit User: ${initialUser.username}`}
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              Assign RBAC group (<code className="mono">Admin</code> / <code className="mono">User</code>),
              roommate widget, rooms, and extra devices.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Close user editor"
          >
            <X size={16} />
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit}>
          <div className="plot-editor-grid">
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="user-edit-username">
                Username
              </label>
              <input
                id="user-edit-username"
                type="text"
                className="field-input mono"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={!isNew}
                placeholder="e.g. alex"
                required
              />
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="user-edit-display">
                Display Name
              </label>
              <input
                id="user-edit-display"
                type="text"
                className="field-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Alex"
                maxLength={64}
              />
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="user-edit-role">
                RBAC Group / Role
              </label>
              <select
                id="user-edit-role"
                className="field-select"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
              >
                <option value="User">User (Restricted Home Dashboard / Assigned Rooms)</option>
                <option value="Admin">Admin (Full access &amp; configuration)</option>
              </select>
            </div>

            {authMode === 'dynamic_security' && (
              <div className="field-group" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="user-edit-password">
                  {isNew ? 'Mosquitto Password' : 'Reset Password (optional)'}
                </label>
                <input
                  id="user-edit-password"
                  type="password"
                  className="field-input"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (!isNew && !password && nextVal) {
                      setMustChangePassword(true);
                    }
                    setPassword(nextVal);
                  }}
                  placeholder={isNew ? 'Min. 6 characters' : 'Leave empty to keep current'}
                />
              </div>
            )}
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            Account enabled (active in Mosquitto Dynamic Security)
          </label>

          {authMode === 'dynamic_security' && (
            <label
              htmlFor="user-edit-must-change-password"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}
            >
              <input
                id="user-edit-must-change-password"
                type="checkbox"
                checked={mustChangePassword}
                onChange={(e) => setMustChangePassword(e.target.checked)}
              />
              Require password change on {isNew ? 'first' : 'next'} login
            </label>
          )}

          {role === 'User' && (
            <>
              <label
                htmlFor="user-edit-allow-room-list"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}
              >
                <input
                  id="user-edit-allow-room-list"
                  type="checkbox"
                  checked={allowRoomList}
                  onChange={(e) => setAllowRoomList(e.target.checked)}
                />
                Allow room list navigation (show assigned rooms and their devices in the room list)
              </label>

              <div className="user-mgmt-scope-note">
                {allowRoomList ? (
                  <>
                    With room list navigation enabled, this <code className="mono">User</code> can
                    browse all assigned rooms in the room list and view/operate the devices in those
                    rooms. Their <strong>Home Dashboard</strong> displays{' '}
                    <strong>Active Lights &amp; Switches</strong>, <strong>Indoor Climate</strong>,{' '}
                    <strong>Doors &amp; Windows</strong>, <strong>System Health</strong>,{' '}
                    <strong>Exceptions &amp; Attention</strong>, <strong>Weather</strong>, and
                    their assigned <strong>Roommate</strong> widget.
                  </>
                ) : (
                  <>
                    Restricted <code className="mono">User</code> accounts automatically see{' '}
                    <strong>Indoor Climate</strong>, <strong>Doors &amp; Windows</strong>,{' '}
                    <strong>Exceptions &amp; Attention</strong>, and <strong>Weather</strong>{' '}
                    widgets on their Home Dashboard, plus the roommate widget, rooms, and extra
                    devices assigned below.
                  </>
                )}
              </div>

              {/* 1. Roommate Widget */}
              <div className="field-group" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="user-edit-roommate">
                  Assigned Roommate Widget (shown on User Home Dashboard)
                </label>
                <select
                  id="user-edit-roommate"
                  className="field-select"
                  value={roommateDevice}
                  onChange={(e) => setRoommateDevice(e.target.value)}
                >
                  <option value="">None</option>
                  {roommateCandidates.map((rm) => (
                    <option key={rm.name} value={rm.name}>
                      {aliasOverrides[rm.name] || rm.alias} ({rm.name} · {rm.type})
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Assigned Rooms */}
              <div className="dash-custom-section">
                <h3 className="dash-custom-heading">
                  Assigned Rooms ({assignedRooms.length})
                </h3>
                <div className="vis-chip-grid">
                  {[...rooms].sort(compareRoomNames).map((r) => {
                    const selected = assignedRooms.some(
                      (x) => x.toLowerCase() === r.toLowerCase()
                    );
                    return (
                      <button
                        key={r}
                        type="button"
                        className={`vis-room-chip ${selected ? 'is-selected' : ''}`}
                        onClick={() => toggleRoom(r)}
                      >
                        {selected && <Check size={12} />}
                        <span className="vis-room-name">{r}</span>
                        <span className="vis-room-count tabular">
                          {roomIndex[r]?.length ?? 0}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Additional Individual Devices */}
              <div className="dash-custom-section">
                <div className="dash-custom-bar">
                  <h3 className="dash-custom-heading">
                    Additional Individual Devices ({assignedDevices.length})
                  </h3>
                  <div className="vis-search-wrap">
                    <Search size={13} className="vis-search-icon" />
                    <input
                      type="text"
                      className="field-input vis-search-input"
                      placeholder="Filter devices…"
                      value={deviceFilter}
                      onChange={(e) => setDeviceFilter(e.target.value)}
                    />
                  </div>
                </div>
                <div className="vis-device-list" style={{ maxHeight: 200 }}>
                  {filteredDevices.map((dev) => {
                    const selected = assignedDevices.some(
                      (x) => x.toLowerCase() === dev.name.toLowerCase()
                    );
                    const effAlias = aliasOverrides[dev.name] || dev.alias;
                    return (
                      <label key={dev.name} className="vis-device-row" style={{ cursor: 'pointer' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleDevice(dev.name)}
                          />
                          <div className="vis-device-info">
                            <span className="vis-device-alias">{effAlias}</span>
                            <span className="vis-device-meta">
                              <span className="mono">{dev.name}</span>
                              {dev.rooms.length > 0 && ` · ${dev.rooms.join(', ')}`}
                              {` · ${dev.widgetType}`}
                            </span>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* Least-privilege Mosquitto Dynamic Security ACL preview */}
          <details className="user-acl-details">
            <summary>
              <Lock size={12} />
              Preview generated Mosquitto Dynamic Security ACLs ({aclPreview.length} rules)
            </summary>
            <pre className="code-block" style={{ marginTop: 8, maxHeight: 160 }}>
              {aclPreview
                .map(
                  (r) =>
                    `${r.allow ? 'ALLOW' : 'DENY '}  ${r.acltype.padEnd(20)}  ${r.topic}`
                )
                .join('\n')}
            </pre>
          </details>

          {error && (
            <div style={{ fontSize: 12.5, color: 'var(--accent-rose)' }} role="alert">
              {error}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              paddingTop: 6,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              {isNew ? 'Create User & Sync ACLs' : 'Save & Sync ACLs'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
