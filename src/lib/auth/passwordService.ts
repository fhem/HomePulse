import { useAuthStore } from '../../store/useAuthStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { UserAccessProfile, UserRole } from '../../types/auth';
import { mqttService } from '../mqtt/mqttService';
import {
  buildDynSecSetPasswordCommands,
  extractFatalDynSecErrors,
  sanitizeUserProfile,
} from './dynsec';
import {
  DEFAULT_DEMO_PASSWORD,
  setDemoPassword,
  verifyDemoPassword,
} from './sessionStorage';

export const MIN_USER_PASSWORD_LENGTH = 6;
export const MAX_USER_PASSWORD_LENGTH = 256;

export interface ChangeOwnPasswordParams {
  username: string;
  currentPassword: string;
  newPassword: string;
  role: UserRole;
  isDemo: boolean;
  wsPathOrUrl: string;
  topicPrefix: string;
}

export interface ChangeOwnPasswordResult {
  via: 'demo' | 'helper' | 'dynsec_direct';
  profile: UserAccessProfile | null;
}

interface HelperResponseBody {
  ok?: boolean;
  code?: string;
  error?: string;
  profile?: unknown;
}

export function validateNewPasswordInput(params: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): string | null {
  if (!params.currentPassword) {
    return 'Please enter your current password.';
  }
  if (params.newPassword.length < MIN_USER_PASSWORD_LENGTH) {
    return `New password must be at least ${MIN_USER_PASSWORD_LENGTH} characters.`;
  }
  if (params.newPassword.length > MAX_USER_PASSWORD_LENGTH) {
    return `New password must not exceed ${MAX_USER_PASSWORD_LENGTH} characters.`;
  }
  if (params.newPassword !== params.confirmPassword) {
    return 'New password and confirmation do not match.';
  }
  if (params.newPassword === params.currentPassword) {
    return 'New password must be different from your current password.';
  }
  return null;
}

async function applyAdminDirectPasswordChange(
  params: ChangeOwnPasswordParams
): Promise<ChangeOwnPasswordResult> {
  // 1. Verify current password directly against Mosquitto before updating
  await mqttService.authenticateWithBroker({
    wsPathOrUrl: params.wsPathOrUrl,
    topicPrefix: params.topicPrefix,
    username: params.username,
    password: params.currentPassword,
  });

  // 2. Execute setClientPassword over the Admin's live $CONTROL/dynamic-security/v1 channel
  const resp = await mqttService.sendDynSecCommands(
    buildDynSecSetPasswordCommands(params.username, params.newPassword)
  );
  const fatalErrors = extractFatalDynSecErrors(resp);
  if (fatalErrors.length > 0) {
    throw new Error(fatalErrors.join(' | '));
  }

  // 3. Clear mustChangePassword locally and sync retained profile/directory BEFORE reconnecting
  useAuthStore.getState().completeOwnPasswordChange({
    newPassword: params.newPassword,
    isDemo: false,
  });
  mqttService.publishUserProfiles(useAuthStore.getState().users);

  // 4. Update active MQTT password so the WebSocket session seamlessly reconnects
  useSettingsStore.getState().updateSettings({
    mqttPassword: params.newPassword,
  });

  return {
    via: 'dynsec_direct',
    profile: useAuthStore.getState().session?.profile ?? null,
  };
}

/**
 * Changes the signed-in user's own password across Demo Mode and live
 * Mosquitto Dynamic Security deployments:
 *   1. Demo Mode: verifies and updates local demo password store & clears `mustChangePassword`.
 *   2. Live Mode: calls the container-internal `POST /api/auth/change-password` helper
 *      (works for both standard `User` and `Admin` accounts without weakening Mosquitto ACLs).
 *   3. Admin fallback: when running outside the OCI container (e.g., local `vite dev`) or
 *      when the helper secret is absent, `Admin` accounts fall back directly to
 *      `$CONTROL/dynamic-security/v1` `setClientPassword`.
 */
export async function changeOwnPassword(
  params: ChangeOwnPasswordParams
): Promise<ChangeOwnPasswordResult> {
  const cleanUser = params.username.trim();
  if (!cleanUser) {
    throw new Error('No signed-in user found.');
  }
  if (!params.currentPassword) {
    throw new Error('Please enter your current password.');
  }
  if (
    params.newPassword.length < MIN_USER_PASSWORD_LENGTH ||
    params.newPassword.length > MAX_USER_PASSWORD_LENGTH
  ) {
    throw new Error(
      `New password must be between ${MIN_USER_PASSWORD_LENGTH} and ${MAX_USER_PASSWORD_LENGTH} characters.`
    );
  }
  if (params.newPassword === params.currentPassword) {
    throw new Error('New password must be different from your current password.');
  }

  // Interactive Demo Mode
  if (params.isDemo) {
    if (!verifyDemoPassword(cleanUser, params.currentPassword)) {
      throw new Error(
        `Current password is incorrect (in Demo Mode the default password is "${DEFAULT_DEMO_PASSWORD}").`
      );
    }
    setDemoPassword(cleanUser, params.newPassword);
    useAuthStore.getState().completeOwnPasswordChange({ isDemo: true });
    return {
      via: 'demo',
      profile: useAuthStore.getState().session?.profile ?? null,
    };
  }

  // Live Mosquitto Dynamic Security: attempt built-in container helper first
  let helperFallbackEligible = false;
  let helperErrorMsg: string | null = null;

  try {
    const response = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify({
        username: cleanUser,
        currentPassword: params.currentPassword,
        newPassword: params.newPassword,
      }),
    });

    const contentType = response.headers.get('content-type') || '';
    let body: HelperResponseBody | null = null;
    if (contentType.includes('application/json')) {
      try {
        body = (await response.json()) as HelperResponseBody;
      } catch {
        body = null;
      }
    }

    if (response.ok && body?.ok) {
      const updatedProfile = body.profile
        ? sanitizeUserProfile(body.profile)
        : null;
      useAuthStore.getState().completeOwnPasswordChange({
        newPassword: params.newPassword,
        updatedProfile,
        isDemo: false,
      });
      useSettingsStore.getState().updateSettings({
        mqttPassword: params.newPassword,
      });
      return {
        via: 'helper',
        profile:
          updatedProfile ?? useAuthStore.getState().session?.profile ?? null,
      };
    }

    // Explicit authentication/validation/rate-limit failures must never fall back
    if (
      response.status === 400 ||
      response.status === 401 ||
      response.status === 429 ||
      response.status === 501
    ) {
      throw new Error(
        body?.error ||
          (response.status === 401
            ? 'Current password is incorrect.'
            : 'Unable to update password.')
      );
    }

    helperErrorMsg =
      body?.error ||
      `Password change endpoint returned HTTP ${response.status}.`;
    helperFallbackEligible =
      params.role === 'Admin' &&
      (response.status === 404 ||
        response.status === 502 ||
        response.status === 503);
  } catch (err) {
    if (err instanceof TypeError) {
      helperFallbackEligible = params.role === 'Admin';
      helperErrorMsg =
        'Unable to reach /api/auth/change-password on the HomePulse server.';
    } else {
      throw err;
    }
  }

  if (helperFallbackEligible) {
    return applyAdminDirectPasswordChange(params);
  }

  throw new Error(
    helperErrorMsg ||
      'Unable to change password. Ensure the HomePulse container is configured with Mosquitto DynSec admin credentials.'
  );
}
