#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════
# AEGIS Protocol — Deploy all Cloud Functions
#
# Each function is independent with its own source folder.
# All use Vertex AI via service account ADC (no API keys).
#
# Project:  vivid-spot-480905-a4
# Region:   us-central1
# Runtime:  Node.js 20
# ═══════════════════════════════════════════════════════════════════

PROJECT="vivid-spot-480905-a4"
REGION="us-central1"
RUNTIME="nodejs20"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "═══════════════════════════════════════════════════"
echo "  AEGIS Protocol — Cloud Functions Deployment"
echo "  Project: $PROJECT | Region: $REGION"
echo "═══════════════════════════════════════════════════"
echo ""

# ─── 1. analyzeScene ──────────────────────────────────────────────
echo "▶ Deploying analyzeScene..."
gcloud functions deploy aegis-analyze-scene \
  --gen2 \
  --runtime=$RUNTIME \
  --region=$REGION \
  --project=$PROJECT \
  --source="$SCRIPT_DIR/analyzeScene" \
  --entry-point=analyzeScene \
  --trigger-http \
  --allow-unauthenticated \
  --memory=512MB \
  --timeout=120s \
  --set-env-vars="VERTEX_LOCATION=$REGION"

echo ""

# ─── 2. generateAudio ─────────────────────────────────────────────
echo "▶ Deploying generateAudio..."
gcloud functions deploy aegis-generate-audio \
  --gen2 \
  --runtime=$RUNTIME \
  --region=$REGION \
  --project=$PROJECT \
  --source="$SCRIPT_DIR/generateAudio" \
  --entry-point=generateAudio \
  --trigger-http \
  --allow-unauthenticated \
  --memory=1024MB \
  --timeout=120s \
  --set-env-vars="VERTEX_LOCATION=$REGION"

echo ""

# ─── 3. liveToken ─────────────────────────────────────────────────
echo "▶ Deploying liveToken..."
gcloud functions deploy aegis-live-token \
  --gen2 \
  --runtime=$RUNTIME \
  --region=$REGION \
  --project=$PROJECT \
  --source="$SCRIPT_DIR/liveToken" \
  --entry-point=liveToken \
  --trigger-http \
  --allow-unauthenticated \
  --memory=256MB \
  --timeout=30s \
  --set-env-vars="VERTEX_LOCATION=$REGION"

echo ""
echo "═══════════════════════════════════════════════════"
echo "  ✅ All functions deployed!"
echo ""
echo "  URLs:"
echo "  • analyzeScene:  https://$REGION-$PROJECT.cloudfunctions.net/aegis-analyze-scene"
echo "  • generateAudio: https://$REGION-$PROJECT.cloudfunctions.net/aegis-generate-audio"
echo "  • liveToken:     https://$REGION-$PROJECT.cloudfunctions.net/aegis-live-token"
echo "═══════════════════════════════════════════════════"
