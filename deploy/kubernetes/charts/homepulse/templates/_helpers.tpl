{{/*
Expand the name of the chart.
*/}}
{{- define "homepulse.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this (by the DNS naming spec).
If release name contains chart name it will be used as a full name.
*/}}
{{- define "homepulse.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "homepulse.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "homepulse.labels" -}}
helm.sh/chart: {{ include "homepulse.chart" . }}
{{ include "homepulse.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/component: frontend
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "homepulse.selectorLabels" -}}
app.kubernetes.io/name: {{ include "homepulse.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "homepulse.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "homepulse.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Create the name of the secret holding sensitive configuration (FHEM Basic Auth)
*/}}
{{- define "homepulse.secretName" -}}
{{- if .Values.secret.existingSecret }}
{{- .Values.secret.existingSecret }}
{{- else if and .Values.externalSecret.enabled .Values.externalSecret.targetName }}
{{- .Values.externalSecret.targetName }}
{{- else }}
{{- printf "%s-secret" (include "homepulse.fullname" .) }}
{{- end }}
{{- end }}

{{/*
Determine whether a custom FHEM TLS CA bundle is configured via fhemTls.*
*/}}
{{- define "homepulse.hasFhemCa" -}}
{{- $tls := .Values.fhemTls | default dict -}}
{{- if or $tls.existingSecret $tls.existingConfigMap $tls.caCert -}}
true
{{- end -}}
{{- end }}

{{/*
Compute the fullname of the bundled eclipse-mosquitto subchart Service
(mirrors `eclipse-mosquitto.fullname` exactly).
*/}}
{{- define "homepulse.mosquittoFullname" -}}
{{- $mosq := index .Values "eclipse-mosquitto" | default dict -}}
{{- if $mosq.fullnameOverride -}}
{{- $mosq.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default "eclipse-mosquitto" $mosq.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end }}

{{/*
Resolve MOSQUITTO_UPSTREAM (`host:port` of Mosquitto's WebSocket listener).
Uses `env.MOSQUITTO_UPSTREAM` when explicitly set; otherwise auto-wires to the
bundled `eclipse-mosquitto` subchart Service (`<mosquitto-fullname>:<websocketPort>`).
*/}}
{{- define "homepulse.mosquittoUpstream" -}}
{{- $env := .Values.env | default dict -}}
{{- $mosq := index .Values "eclipse-mosquitto" | default dict -}}
{{- $mosqEnabled := true -}}
{{- if hasKey $mosq "enabled" -}}
{{- $mosqEnabled = $mosq.enabled -}}
{{- end -}}
{{- if $env.MOSQUITTO_UPSTREAM -}}
{{- $env.MOSQUITTO_UPSTREAM -}}
{{- else if $mosqEnabled -}}
{{- $svc := $mosq.service | default dict -}}
{{- $wsPort := $svc.websocketPort | default 9001 -}}
{{- printf "%s:%v" (include "homepulse.mosquittoFullname" .) $wsPort -}}
{{- else -}}
mosquitto:9001
{{- end -}}
{{- end }}

{{/*
Resolve MOSQUITTO_TCP_UPSTREAM (`host:port` of Mosquitto's native TCP MQTT listener
used internally by the loopback self-service password helper).
Uses `env.MOSQUITTO_TCP_UPSTREAM` when explicitly set; otherwise auto-wires to the
bundled `eclipse-mosquitto` subchart Service (`<mosquitto-fullname>:<mqttPort>`).
*/}}
{{- define "homepulse.mosquittoTcpUpstream" -}}
{{- $env := .Values.env | default dict -}}
{{- $mosq := index .Values "eclipse-mosquitto" | default dict -}}
{{- $mosqEnabled := true -}}
{{- if hasKey $mosq "enabled" -}}
{{- $mosqEnabled = $mosq.enabled -}}
{{- end -}}
{{- if $env.MOSQUITTO_TCP_UPSTREAM -}}
{{- $env.MOSQUITTO_TCP_UPSTREAM -}}
{{- else if $mosqEnabled -}}
{{- $svc := $mosq.service | default dict -}}
{{- $mqttPort := $svc.mqttPort | default 1883 -}}
{{- printf "%s:%v" (include "homepulse.mosquittoFullname" .) $mqttPort -}}
{{- else -}}
mosquitto:1883
{{- end -}}
{{- end }}

{{/*
Compute the secret name of the bundled eclipse-mosquitto subchart
(mirrors `eclipse-mosquitto.secretName` exactly).
*/}}
{{- define "homepulse.mosquittoSecretName" -}}
{{- $mosq := index .Values "eclipse-mosquitto" | default dict -}}
{{- $sec := $mosq.secret | default dict -}}
{{- $ext := $mosq.externalSecret | default dict -}}
{{- if $sec.existingSecret -}}
{{- $sec.existingSecret -}}
{{- else if and $ext.enabled $ext.targetName -}}
{{- $ext.targetName -}}
{{- else -}}
{{- printf "%s-secret" (include "homepulse.mosquittoFullname" .) -}}
{{- end -}}
{{- end }}

{{/*
Return the appropriate apiVersion for PodDisruptionBudget.
*/}}
{{- define "homepulse.pdb.apiVersion" -}}
{{- if .Capabilities.APIVersions.Has "policy/v1" -}}
policy/v1
{{- else -}}
policy/v1beta1
{{- end -}}
{{- end }}

{{/*
Return the appropriate apiVersion for HorizontalPodAutoscaler.
*/}}
{{- define "homepulse.hpa.apiVersion" -}}
{{- if .Capabilities.APIVersions.Has "autoscaling/v2" -}}
autoscaling/v2
{{- else -}}
autoscaling/v2beta2
{{- end -}}
{{- end }}
