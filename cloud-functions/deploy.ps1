# ═══════════════════════════════════════════════════════════════════
# AEGIS Protocol — Deploy all Cloud Functions (PowerShell)
#
# Each function is independent with its own source folder.
# ALL use Vertex AI via service account ADC — ZERO API keys anywhere.
#
# Project:  vivid-spot-480905-a4
# Region:   us-central1
# Runtime:  Node.js 20
# ═══════════════════════════════════════════════════════════════════

$PROJECT = "vivid-spot-480905-a4"
$REGION  = "us-central1"
$RUNTIME = "nodejs20"
$ROOT    = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host ""
Write-Host "══════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  AEGIS Protocol — Cloud Functions Deployment" -ForegroundColor Cyan
Write-Host "  Project: $PROJECT | Region: $REGION | ALL Vertex AI ADC" -ForegroundColor Cyan
Write-Host "══════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host ""

# ─── 1. analyzeScene ──────────────────────────────────────────────
Write-Host "▶ [1/4] Deploying analyzeScene..." -ForegroundColor Yellow
gcloud functions deploy aegis-analyze-scene `
  --gen2 `
  --runtime=$RUNTIME `
  --region=$REGION `
  --project=$PROJECT `
  --source="$ROOT\analyzeScene" `
  --entry-point=analyzeScene `
  --trigger-http `
  --allow-unauthenticated `
  --memory=512MB `
  --timeout=120s `
  --set-env-vars="VERTEX_LOCATION=$REGION"

Write-Host ""

# ─── 2. generateAudio ─────────────────────────────────────────────
Write-Host "▶ [2/4] Deploying generateAudio..." -ForegroundColor Yellow
gcloud functions deploy aegis-generate-audio `
  --gen2 `
  --runtime=$RUNTIME `
  --region=$REGION `
  --project=$PROJECT `
  --source="$ROOT\generateAudio" `
  --entry-point=generateAudio `
  --trigger-http `
  --allow-unauthenticated `
  --memory=1024MB `
  --timeout=120s `
  --set-env-vars="VERTEX_LOCATION=$REGION"

Write-Host ""

# ─── 3. liveToken (Vertex AI ADC — access token for Live WS) ─────
Write-Host "▶ [3/4] Deploying liveToken..." -ForegroundColor Yellow
gcloud functions deploy aegis-live-token `
  --gen2 `
  --runtime=$RUNTIME `
  --region=$REGION `
  --project=$PROJECT `
  --source="$ROOT\liveToken" `
  --entry-point=liveToken `
  --trigger-http `
  --allow-unauthenticated `
  --memory=256MB `
  --timeout=30s `
  --set-env-vars="VERTEX_LOCATION=$REGION"

Write-Host ""

# ─── 4. vision (Gemini 3 Flash/Pro scene analysis) ────────────────
Write-Host "▶ [4/4] Deploying vision..." -ForegroundColor Yellow
gcloud functions deploy aegis-vision `
  --gen2 `
  --runtime=$RUNTIME `
  --region=$REGION `
  --project=$PROJECT `
  --source="$ROOT\vision" `
  --entry-point=vision `
  --trigger-http `
  --allow-unauthenticated `
  --memory=1024MB `
  --timeout=120s `
  --set-env-vars="VERTEX_LOCATION=global"

Write-Host ""
Write-Host "══════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host "  ✅ All 4 functions deployed — 100% Vertex AI ADC!" -ForegroundColor Green
Write-Host "  ⛔ ZERO API keys used anywhere" -ForegroundColor Green
Write-Host ""
Write-Host "  URLs:" -ForegroundColor White
Write-Host "  • analyzeScene:  https://$REGION-$PROJECT.cloudfunctions.net/aegis-analyze-scene" -ForegroundColor Gray
Write-Host "  • generateAudio: https://$REGION-$PROJECT.cloudfunctions.net/aegis-generate-audio" -ForegroundColor Gray
Write-Host "  • liveToken:     https://$REGION-$PROJECT.cloudfunctions.net/aegis-live-token" -ForegroundColor Gray
Write-Host "  • vision:        https://$REGION-$PROJECT.cloudfunctions.net/aegis-vision" -ForegroundColor Gray
Write-Host "══════════════════════════════════════════════════════" -ForegroundColor Green
