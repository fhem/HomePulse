# HomePulse Helm Chart

A security-hardened Helm chart for deploying **HomePulse** — a modern, responsive Smart-Home dashboard for **FHEM** powered by MQTT over WebSockets and **Eclipse Mosquitto**.

This chart is designed to comply with the Kubernetes **`restricted` Pod Security Standard** (non-root execution, read-only root filesystem, dropped capabilities, `RuntimeDefault` seccomp profile) and optionally bundles a local **`eclipse-mosquitto`** subchart dependency.

---

## Architecture Overview

HomePulse runs as a stateless, unprivileged NGINX reverse proxy + React SPA container (`git.cooltux.net/marko/homepulse`, UID/GID `101:101`) that connects to:

1. **FHEMWEB (`FHEM_UPSTREAM`)** — proxied via `/fhem` for initial `jsonlist2` device discovery and `93_DbLog` historical plot queries. Supports server-side HTTP Basic Auth (`FHEM_BASIC_AUTH_B64`) and optional custom TLS CA bundles (`fhemTls.*`).
2. **Eclipse Mosquitto (`MOSQUITTO_UPSTREAM`)** — proxied via `/ws` for real-time MQTT over WebSockets, shared UI configuration (`homepulse/config/shared`), and runtime Dynamic Security RBAC (`$CONTROL/dynamic-security/v1`).

When the bundled `eclipse-mosquitto` subchart is enabled (`eclipse-mosquitto.enabled: true`), the helper `homepulse.mosquittoUpstream` in [`templates/_helpers.tpl`](templates/_helpers.tpl) automatically wires `MOSQUITTO_UPSTREAM` to:

```text
<mosquitto-fullname>:<eclipse-mosquitto.service.websocketPort>
```

(default WebSocket port: `9001`). If `env.MOSQUITTO_UPSTREAM` is explicitly set, that value takes precedence.

---

## Prerequisites

- **Kubernetes** 1.24+ (compatible with `restricted` Pod Security Standard)
- **Helm** 3.8+
- **FHEM** reachable from the cluster (HTTP or HTTPS) with `MQTT2_CLIENT` and `MQTT_GENERIC_BRIDGE` configured
- A **StorageClass** supporting `ReadWriteOnce` PVCs (when `eclipse-mosquitto.persistence.enabled: true`)
- Optional:
  - **Ingress controller** (e.g., `ingress-nginx`, Traefik) or **Gateway API** controller
  - **MetalLB / Cilium L2** (or `NodePort`) if exposing Mosquitto TCP `1883` to an external FHEM server on your LAN
  - **External Secrets Operator** for secret management via `ExternalSecret`

---

## Quick Start

### 1. Build Chart Dependencies

Because `eclipse-mosquitto` is referenced as a local file dependency (`file://../eclipse-mosquitto`), build or update the subchart dependencies first:

```sh
cd deploy/kubernetes/charts/homepulse
helm dependency build
# or
helm dependency update
```

### 2. Create a Custom Values File

Create a `my-values.yaml` file with your FHEM endpoint and Mosquitto bootstrap passwords (see [Bundled `eclipse-mosquitto` Dependency](#bundled-eclipse-mosquitto-dependency) below):

```yaml
env:
  FHEM_UPSTREAM: "http://192.168.178.10:8083"
  HOMEPULSE_MQTT_TOPIC_PREFIX: "fhem"

secret:
  data:
    # printf '%s' 'fhemuser:fhempassword' | base64 -w0
    FHEM_BASIC_AUTH_B64: ""

eclipse-mosquitto:
  enabled: true
  dynamicSecurity:
    topicPrefix: "fhem" # Must match env.HOMEPULSE_MQTT_TOPIC_PREFIX
  secret:
    data:
      ADMIN_PASSWORD: "change-me-admin-password"
      FHEM_PASSWORD: "change-me-fhem-password"
  externalService:
    enabled: true
    type: LoadBalancer
    loadBalancerIP: "192.168.178.50"
    loadBalancerSourceRanges:
      - "192.168.178.10/32"

ingress:
  enabled: true
  className: nginx
  annotations:
    nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
  hosts:
    - host: homepulse.local
      paths:
        - path: /
          pathType: Prefix
```

### 3. Install the Chart

```sh
helm upgrade --install homepulse deploy/kubernetes/charts/homepulse \
  --namespace homepulse \
  --create-namespace \
  -f my-values.yaml
```

### 4. Uninstall the Chart

```sh
helm uninstall homepulse --namespace homepulse
```

> [!IMPORTANT]
> Uninstalling the release does not automatically delete the Mosquitto PVC if you want to preserve retained state and `dynamic-security.json`, depending on your StorageClass reclaim policy and `helm.sh/resource-policy` annotations.

---

## Bundled `eclipse-mosquitto` Dependency

In [`Chart.yaml`](Chart.yaml), HomePulse declares a conditional dependency on the local, non-Bitnami `eclipse-mosquitto` chart:

```yaml
dependencies:
  - name: eclipse-mosquitto
    version: "0.2.0"
    repository: "file://../eclipse-mosquitto"
    condition: eclipse-mosquitto.enabled
```

The subchart deploys the official `docker.io/library/eclipse-mosquitto` (2.x) image hardened for the `restricted` Pod Security Standard (UID/GID `1883:1883`, `readOnlyRootFilesystem: true`) with:

- `replicaCount: 1` and `strategy.type: Recreate` (required to avoid `ReadWriteOnce` PVC attach conflicts)
- An internal `ClusterIP` Service exposing both MQTT TCP (`1883`) and WebSockets (`9001`)
- An optional `externalService` exposing **only** native MQTT TCP (`1883`) for external FHEM `MQTT2_CLIENT` connections
- An automated, idempotent `init-dynamic-security` initContainer on first boot

All settings for the subchart are configured under the `eclipse-mosquitto:` key in `values.yaml`. Any parameter defined in [`deploy/kubernetes/charts/eclipse-mosquitto/values.yaml`](../eclipse-mosquitto/values.yaml) can be overridden there.

### Required Alignments Between HomePulse and Mosquitto

Keep these values synchronized between the parent chart and the subchart:

| HomePulse Setting | Mosquitto Subchart Setting | Purpose |
| --- | --- | --- |
| `env.HOMEPULSE_MQTT_TOPIC_PREFIX` | `eclipse-mosquitto.dynamicSecurity.topicPrefix` | Topic prefix granted to `homepulse-admin` and `fhem-bridge` roles (default: `"fhem"`). |
| `env.HOMEPULSE_AUTH_MODE` | `eclipse-mosquitto.authMode` | Authentication backend: `"dynamic_security"` (default) or `"oidc"`. |
| `env.MOSQUITTO_UPSTREAM` | `eclipse-mosquitto.service.websocketPort` | Leave `MOSQUITTO_UPSTREAM: ""` to auto-wire to `<mosquitto-fullname>:<websocketPort>`. |

### Authentication & Dynamic Security Bootstrap

When `authMode` is `"dynamic_security"` and `dynamicSecurity.init.enabled` is `true`, the non-root `init-dynamic-security` initContainer runs `/mosquitto/init/init-dynsec.sh` on first boot (only if `/mosquitto/data/dynamic-security.json` does not yet exist). It creates:

- Groups: `Admin` and `User`
- Roles: `dynsec-admin`, `homepulse-admin`, and (when `fhemClient.enabled: true`) `fhem-bridge`
- Bootstrap admin account (`dynamicSecurity.adminUsername`, default `"admin"`) with password from `ADMIN_PASSWORD`
- Optional FHEM service account (`dynamicSecurity.fhemClient.username`, default `"fhem"`) with password from `FHEM_PASSWORD`

Existing `dynamic-security.json` files on the PVC are preserved across pod restarts and chart upgrades so users and ACLs managed in the HomePulse UI are never overwritten. Only set `dynamicSecurity.init.forceOverwrite: true` if you want to back up and recreate the file from scratch.

Provide the initial credentials via **one** of:

1. **Inline chart-managed Secret:**
   ```yaml
   eclipse-mosquitto:
     secret:
       create: true
       data:
         ADMIN_PASSWORD: "your-admin-password"
         FHEM_PASSWORD: "your-fhem-password"
   ```
2. **Existing Kubernetes Secret:**
   ```yaml
   eclipse-mosquitto:
     secret:
       create: false
       existingSecret: "my-mosquitto-creds"
       adminPasswordKey: "ADMIN_PASSWORD"
       fhemPasswordKey: "FHEM_PASSWORD"
   ```
3. **External Secrets Operator:**
   ```yaml
   eclipse-mosquitto:
     secret:
       create: false
     externalSecret:
       enabled: true
       secretStoreRef:
         name: my-cluster-secret-store
         kind: ClusterSecretStore
       data:
         - secretKey: ADMIN_PASSWORD
           remoteRef:
             key: homepulse/mosquitto
             property: admin_password
         - secretKey: FHEM_PASSWORD
           remoteRef:
             key: homepulse/mosquitto
             property: fhem_password
   ```
4. **Pre-seeded `dynamic-security.json` Secret:**
   ```yaml
   eclipse-mosquitto:
     dynamicSecurity:
       init:
         enabled: true
         existingConfigSecret: "preseeded-dynsec"
         existingConfigSecretKey: "dynamic-security.json"
   ```

### Exposing MQTT TCP `1883` to an External FHEM Server

To allow an external FHEM `MQTT2_CLIENT` on your LAN to connect to Mosquitto while keeping WebSockets (`9001`) strictly inside the cluster, enable `externalService`:

```yaml
eclipse-mosquitto:
  externalService:
    enabled: true
    type: LoadBalancer # or NodePort
    mqttPort: 1883
    loadBalancerIP: "192.168.178.50"
    loadBalancerSourceRanges:
      - "192.168.178.0/24"
```

### Using an External Mosquitto Broker

To disable the bundled subchart and connect HomePulse to an already-running Mosquitto broker:

```yaml
env:
  MOSQUITTO_UPSTREAM: "mosquitto.mqtt-system.svc.cluster.local:9001"

eclipse-mosquitto:
  enabled: false
```

### OIDC Mode (`authMode: "oidc"` with `mosquitto-go-auth`)

For Keycloak / OIDC authentication, use the bundled [`values-oidc.yaml`](values-oidc.yaml) overlay (the Helm equivalent of `deploy/docker/compose.oidc.yaml`). It switches both HomePulse and the `eclipse-mosquitto` subchart to `oidc` mode, overrides the Mosquitto image to `docker.io/iegomez/mosquitto-go-auth:3.0.0-mosquitto_2.0.18`, disables the `init-dynamic-security` initContainer, and mounts your `go-auth.conf` Secret at `/mosquitto/config/go-auth.d`:

1. Create a Kubernetes Secret containing `go-auth.conf` (and optional `fhem.passwd` / `fhem.acl`). Because Mosquitto mounts this Secret at `/mosquitto/config/go-auth.d`, set `auth_opt_files_password_path /mosquitto/config/go-auth.d/fhem.passwd` and `auth_opt_files_acl_path /mosquitto/config/go-auth.d/fhem.acl` inside `go-auth.conf` (`include_dir` only parses `*.conf` files):

```sh
kubectl -n homepulse create secret generic mosquitto-go-auth-secret \
  --from-file=go-auth.conf=./go-auth.conf \
  --from-file=fhem.passwd=./fhem.passwd \
  --from-file=fhem.acl=./fhem.acl
```

2. Deploy with your base values plus the OIDC overlay:

```sh
helm upgrade --install homepulse deploy/kubernetes/charts/homepulse \
  --namespace homepulse \
  --create-namespace \
  -f my-values.yaml \
  -f deploy/kubernetes/charts/homepulse/values-oidc.yaml
```

Alternatively, copy [`values-oidc.yaml`](values-oidc.yaml) and customize `env.HOMEPULSE_OIDC_*` and `eclipse-mosquitto.oidcGoAuth.existingSecret` (or inline `eclipse-mosquitto.secret.oidcFiles`). Note that the subchart uses native kubelet `tcpSocket` probes (ports `1883` and `9001`), so Debian-based `mosquitto-go-auth` images work without requiring `nc`.

---

## Key Configuration Reference

### HomePulse Core (`values.yaml`)

| Parameter | Default | Description |
| --- | --- | --- |
| `replicaCount` | `1` | Number of stateless HomePulse frontend replicas. |
| `strategy.type` | `RollingUpdate` | Deployment rollout strategy. |
| `image.repository` | `git.cooltux.net/marko/homepulse` | HomePulse OCI container image. |
| `image.pullPolicy` | `IfNotPresent` | Image pull policy. |
| `image.tag` | `""` | Image tag (defaults to chart `appVersion`: `"0.5.0"`). |
| `hostAliases` | `[]` | Optional `/etc/hosts` entries (useful for LAN FHEM hostnames with TLS). |
| `tmpVolume.sizeLimit` | `32Mi` | Size limit for ephemeral `/tmp` volume (required for `readOnlyRootFilesystem`). |
| `service.type` | `ClusterIP` | Kubernetes Service type (`ClusterIP`, `NodePort`, `LoadBalancer`). |
| `service.port` | `8080` | Service HTTP port. |
| `ingress.enabled` | `false` | Enable Ingress resource (set WebSocket timeouts to `"3600"` for `ingress-nginx`). |
| `httpRoute.enabled` | `false` | Enable Gateway API `HTTPRoute`. |
| `gateway.enabled` | `false` | Provision a dedicated Gateway API `Gateway`. |
| `networkPolicy.enabled` | `true` | Creates a `NetworkPolicy` (wildcard allow-all by default; ready to restrict). |
| `podDisruptionBudget.enabled` | `false` | Enable `PodDisruptionBudget`. |
| `autoscaling.enabled` | `false` | Enable `HorizontalPodAutoscaler`. |
| `resources.requests` | `25m` CPU / `32Mi` RAM | Pod resource requests. |
| `resources.limits` | `200m` CPU / `128Mi` RAM | Pod resource limits. |

### Environment Variables (`env.*`)

| Parameter | Default | Description |
| --- | --- | --- |
| `env.FHEM_UPSTREAM` | `"fhem.local:8083"` | Upstream FHEMWEB endpoint (`host:port`, `http://...`, or `https://...`). |
| `env.FHEM_UPSTREAM_SCHEME` | `""` | Explicit scheme override (`"http"` or `"https"`). |
| `env.FHEM_UPSTREAM_TLS_VERIFY` | `"true"` | Verify upstream FHEM TLS certificate when using HTTPS. |
| `env.FHEM_UPSTREAM_SNI` | `""` | Optional TLS SNI / `Host` header override when `FHEM_UPSTREAM` is an IP literal. |
| `env.FHEM_UPSTREAM_CA_CERT` | `""` | CA bundle path (auto-populated when `fhemTls.*` is configured). |
| `env.MOSQUITTO_UPSTREAM` | `""` | Mosquitto WebSocket `host:port` (auto-wired to subchart when empty). |
| `env.HOMEPULSE_MQTT_TOPIC_PREFIX` | `"fhem"` | Base MQTT topic prefix used by FHEM `MQTT_GENERIC_BRIDGE`. |
| `env.HOMEPULSE_MQTT_STATE_SET_STYLE` | `"bare"` | State command payload format (`"bare"` or `"set_prefix"`). |
| `env.HOMEPULSE_CACHE_TTL_MS` | `"3600000"` | Structural `jsonlist2` cache TTL in milliseconds (default: 1 hour). |
| `env.HOMEPULSE_MQTT_USERNAME` | `""` | Optional pre-filled username on the login form. |
| `env.HOMEPULSE_HIDDEN_ROOMS` | `""` | Comma-separated list of FHEM rooms hidden by default. |
| `env.HOMEPULSE_HIDDEN_DEVICES` | `""` | Comma-separated list of FHEM devices hidden by default. |
| `env.HOMEPULSE_BLIND_100_MODE` | `"auto"` | Roller-blind 100% semantics (`"auto"`, `"100_open"`, `"100_closed"`). |
| `env.HOMEPULSE_DEMO_MODE_ENABLED` | `"true"` | Show "Interactive Demo Mode (No FHEM Required)" on the login screen (`"true"` or `"false"`). |
| `env.HOMEPULSE_AUTH_MODE` | `"dynamic_security"` | Auth mode (`"dynamic_security"` or `"oidc"`). |

### FHEM TLS CA & Basic Auth (`fhemTls.*`, `secret.*`, `externalSecret.*`)

- **Custom CA bundle (`fhemTls`):** Mount a private CA PEM at `/etc/homepulse/tls/ca.crt` via **one** of `fhemTls.existingSecret`, `fhemTls.existingConfigMap`, or inline `fhemTls.caCert` (key defaults to `ca.crt`).
- **Server-side FHEM Basic Auth (`secret`):** Provide `FHEM_BASIC_AUTH_B64` (`printf '%s' 'user:pass' | base64 -w0`) via `secret.data`, `secret.existingSecret`, or `externalSecret`. Set `secret.mountAsFile: true` to mount it at `/run/secrets/fhem_basic_auth` instead of injecting an environment variable.

### Bundled `eclipse-mosquitto` (`eclipse-mosquitto.*`)

| Parameter | Default | Description |
| --- | --- | --- |
| `eclipse-mosquitto.enabled` | `true` | Deploy the bundled `eclipse-mosquitto` subchart. |
| `eclipse-mosquitto.authMode` | `"dynamic_security"` | Auth mode (`"dynamic_security"` or `"oidc"`). |
| `eclipse-mosquitto.dynamicSecurity.topicPrefix` | `"fhem"` | Topic prefix for RBAC roles (match `env.HOMEPULSE_MQTT_TOPIC_PREFIX`). |
| `eclipse-mosquitto.dynamicSecurity.adminUsername` | `"admin"` | Bootstrap Dynamic Security admin username. |
| `eclipse-mosquitto.dynamicSecurity.fhemClient.enabled` | `true` | Create a dedicated FHEM `MQTT2_CLIENT` account. |
| `eclipse-mosquitto.dynamicSecurity.fhemClient.username` | `"fhem"` | Username for the FHEM client account. |
| `eclipse-mosquitto.dynamicSecurity.init.enabled` | `true` | Run the idempotent `init-dynamic-security` initContainer. |
| `eclipse-mosquitto.dynamicSecurity.init.forceOverwrite` | `false` | Back up and recreate `dynamic-security.json` on next start. |
| `eclipse-mosquitto.dynamicSecurity.init.existingConfigSecret` | `""` | Pre-seeded Secret containing `dynamic-security.json`. |
| `eclipse-mosquitto.secret.create` | `true` | Create a chart-managed Secret for Mosquitto credentials. |
| `eclipse-mosquitto.secret.existingSecret` | `""` | Existing Secret providing `ADMIN_PASSWORD` and `FHEM_PASSWORD`. |
| `eclipse-mosquitto.externalSecret.enabled` | `false` | Manage Mosquitto credentials via External Secrets Operator. |
| `eclipse-mosquitto.persistence.enabled` | `true` | Persist `/mosquitto/data` (`mosquitto.db` and `dynamic-security.json`). |
| `eclipse-mosquitto.persistence.storageClass` | `""` | StorageClass name (empty = cluster default). |
| `eclipse-mosquitto.persistence.size` | `1Gi` | PVC storage size. |
| `eclipse-mosquitto.service.type` | `ClusterIP` | Internal Service type exposing TCP `1883` and WebSockets `9001`. |
| `eclipse-mosquitto.service.mqttPort` | `1883` | Internal MQTT TCP port. |
| `eclipse-mosquitto.service.websocketPort` | `9001` | Internal MQTT WebSocket port. |
| `eclipse-mosquitto.externalService.enabled` | `false` | Expose only MQTT TCP `1883` externally for FHEM `MQTT2_CLIENT`. |
| `eclipse-mosquitto.externalService.type` | `LoadBalancer` | External Service type (`LoadBalancer` or `NodePort`). |
| `eclipse-mosquitto.externalService.loadBalancerIP` | `""` | Static IP for MetalLB / LoadBalancer. |
| `eclipse-mosquitto.externalService.loadBalancerSourceRanges` | `[]` | Allowed source CIDRs for the external MQTT Service. |
| `eclipse-mosquitto.tcpRoute.enabled` | `false` | Enable Gateway API `TCPRoute` (`v1alpha2`) for MQTT TCP `1883`. |
| `eclipse-mosquitto.tcpRoute.apiVersion` | `"gateway.networking.k8s.io/v1alpha2"` | API version for the `TCPRoute` resource. |
| `eclipse-mosquitto.tcpRoute.parentRefs` | `[]` | Parent Gateways to attach to (defaults to chart Gateway if enabled). |
| `eclipse-mosquitto.tcpRoute.rules` | `[]` | Custom routing rules (defaults to `service.mqttPort`). |
| `eclipse-mosquitto.gateway.enabled` | `false` | Provision a dedicated Gateway API `Gateway` for Mosquitto. |
| `eclipse-mosquitto.gateway.gatewayClassName` | `""` | GatewayClass name (required when `gateway.enabled: true`). |
| `eclipse-mosquitto.gateway.listeners` | `[TCP:1883]` | Listeners configured on the Mosquitto Gateway. |
| `eclipse-mosquitto.gateway.addresses` | `[]` | Optional IP/hostname addresses requested for the Gateway. |

---

## Troubleshooting

- **WebSocket connections drop after 60 seconds:** On `ingress-nginx`, add:
  ```yaml
  ingress:
    annotations:
      nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
      nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
  ```
- **`init-dynamic-security` fails on first boot:** Confirm `ADMIN_PASSWORD` (and `FHEM_PASSWORD` when `fhemClient.enabled: true`) are provided via `eclipse-mosquitto.secret.data`, `secret.existingSecret`, or `externalSecret`.
