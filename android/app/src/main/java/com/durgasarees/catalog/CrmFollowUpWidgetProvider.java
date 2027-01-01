package com.durgasarees.catalog;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;

import com.google.android.gms.tasks.Tasks;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GetTokenResult;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

public class CrmFollowUpWidgetProvider extends AppWidgetProvider {
    public static final String PREFS_NAME = "ds_crm_widget_prefs";
    public static final String KEY_IS_SUPER_ADMIN = "isSuperAdmin";
    public static final String KEY_ITEMS_JSON = "crm_widget_items_json";
    public static final String KEY_DUE_COUNT = "crm_widget_due_count";
    public static final String KEY_DUE_DATE = "crm_widget_due_date";
    public static final String KEY_LAST_CLICKED_CODE = "crm_widget_last_clicked_code";
    public static final String KEY_WIDGET_NONCE = "crm_widget_action_nonce";
    public static final String ACTION_WIDGET_ITEM = "com.durgasarees.catalog.ACTION_WIDGET_ITEM";

    private static synchronized String getOrCreateWidgetNonce(Context context, SharedPreferences widgetSp) {
        String nonce = widgetSp != null ? widgetSp.getString(KEY_WIDGET_NONCE, "") : "";
        if (nonce == null || nonce.trim().isEmpty()) {
            nonce = java.util.UUID.randomUUID().toString();
            if (widgetSp != null) {
                widgetSp.edit().putString(KEY_WIDGET_NONCE, nonce).apply();
            }
        }
        return nonce;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context != null && intent != null && ACTION_WIDGET_ITEM.equals(intent.getAction())) {
            handleWidgetItemAction(context, intent);
            return;
        }
        super.onReceive(context, intent);
    }

    private void handleWidgetItemAction(Context context, Intent intent) {
        SharedPreferences widgetSp = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences callSp = context.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
        boolean isSuperAdmin = widgetSp.getBoolean(KEY_IS_SUPER_ADMIN, false)
                && callSp.getBoolean("is_super_admin", false);
        if (!isSuperAdmin) return;
        String expectedNonce = widgetSp.getString(KEY_WIDGET_NONCE, "");
        String gotNonce = intent.getStringExtra("widgetNonce");
        if (expectedNonce == null || expectedNonce.isEmpty() || !expectedNonce.equals(gotNonce)) {
            return;
        }

        String widgetAction = intent.getStringExtra("widgetAction");
        String partyCode = intent.getStringExtra("partyCode");
        String partyName = intent.getStringExtra("partyName");
        String docId = intent.getStringExtra("docId");

        if ("done".equals(widgetAction)) {
            markDoneFromWidget(context, widgetSp, docId, partyCode, partyName);
            return;
        }

        if (partyCode != null && !partyCode.trim().isEmpty()) {
            widgetSp.edit().putString(KEY_LAST_CLICKED_CODE, partyCode.trim()).apply();
            refreshAllWidgets(context);
        }

        Intent launch = new Intent(context, MainActivity.class);
        launch.setAction(Intent.ACTION_VIEW);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra("openTarget", "party_report");
        if (partyCode != null) launch.putExtra("partyCode", partyCode);
        launch.setData(Uri.parse("durgasarees://crmwidget/row/" + System.currentTimeMillis()));
        try {
            context.startActivity(launch);
        } catch (Throwable ignored) {}
    }

    private static String fallbackDocId(String raw) {
        if (raw == null || raw.trim().isEmpty()) return "";
        return raw.trim().toUpperCase(Locale.US)
                .replace("/", "__SLASH__")
                .replace(".", "_DOT_")
                .replace(" ", "_");
    }

    private void markDoneFromWidget(final Context context, final SharedPreferences widgetSp, final String docId, final String partyCode, final String partyName) {
        final String targetDocId = (docId != null && !docId.trim().isEmpty()) ? docId.trim() : fallbackDocId(partyCode);
        if (targetDocId.isEmpty()) return;

        try {
            JSONArray oldArr = new JSONArray(widgetSp.getString(KEY_ITEMS_JSON, "[]"));
            JSONArray nextArr = new JSONArray();
            final String todayStr = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            int nextDue = 0;
            for (int i = 0; i < oldArr.length(); i++) {
                JSONObject o = oldArr.optJSONObject(i);
                if (o == null) continue;
                String oDoc = o.optString("docId", "");
                String oCode = o.optString("partyCode", "");
                boolean matches = (!oDoc.isEmpty() && oDoc.equals(targetDocId))
                        || (partyCode != null && !partyCode.isEmpty() && partyCode.equalsIgnoreCase(oCode));
                if (!matches) {
                    nextArr.put(o);
                    if (resolveIsOverdue(o, todayStr) || resolveIsToday(o, todayStr)) nextDue++;
                }
            }
            widgetSp.edit()
                    .putString(KEY_ITEMS_JSON, nextArr.toString())
                    .putInt(KEY_DUE_COUNT, nextDue)
                    .putString(KEY_DUE_DATE, todayStr)
                    .apply();
            refreshAllWidgets(context);
        } catch (Throwable ignored) {}

        final PendingResult pr = goAsync();
        final String label = (partyName != null && !partyName.trim().isEmpty()) ? partyName.trim() : (partyCode != null ? partyCode : "Follow-up");
        new Thread(() -> {
            boolean ok = false;
            try {
                FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
                if (user != null) {
                    GetTokenResult tr = Tasks.await(user.getIdToken(false), 15, TimeUnit.SECONDS);
                    String tok = tr != null ? tr.getToken() : null;
                    if (tok != null && !tok.isEmpty()) {
                        String encId = URLEncoder.encode(targetDocId, "UTF-8").replace("+", "%20");
                        SimpleDateFormat isoFmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                        isoFmt.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                        String nowIso = isoFmt.format(new Date());
                        URL url = new URL("https://firestore.googleapis.com/v1/projects/durga-sarees/databases/(default)/documents/PartyCRM/" + encId + "?updateMask.fieldPaths=status&updateMask.fieldPaths=updatedAt");
                        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                        conn.setRequestMethod("POST");
                        conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
                        conn.setRequestProperty("Authorization", "Bearer " + tok);
                        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                        conn.setConnectTimeout(12000);
                        conn.setReadTimeout(12000);
                        conn.setDoOutput(true);
                        String payload = "{\"fields\":{\"status\":{\"stringValue\":\"done\"},\"updatedAt\":{\"timestampValue\":\"" + nowIso + "\"}}}";
                        byte[] body = payload.getBytes(StandardCharsets.UTF_8);
                        try (OutputStream os = conn.getOutputStream()) {
                            os.write(body);
                        }
                        int code = conn.getResponseCode();
                        ok = (code >= 200 && code < 300);
                        conn.disconnect();
                    }
                }
            } catch (Throwable ignored) {}
            final boolean finalOk = ok;
            new Handler(Looper.getMainLooper()).post(() -> {
                Toast.makeText(
                        context.getApplicationContext(),
                        finalOk ? ("✓ Done: " + label) : ("Could not sync Done for " + label + " (retry in app)"),
                        Toast.LENGTH_SHORT
                ).show();
            });
            try { pr.finish(); } catch (Throwable ignored) {}
        }).start();
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (context == null || appWidgetManager == null || appWidgetIds == null) return;
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
        try {
            appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widgetListView);
        } catch (Throwable ignored) {}
    }

    public static void refreshAllWidgets(Context context) {
        if (context == null) return;
        try {
            AppWidgetManager awm = AppWidgetManager.getInstance(context);
            if (awm == null) return;
            ComponentName cn = new ComponentName(context, CrmFollowUpWidgetProvider.class);
            int[] ids = awm.getAppWidgetIds(cn);
            if (ids != null && ids.length > 0) {
                for (int id : ids) {
                    updateSingleWidget(context, awm, id);
                }
                awm.notifyAppWidgetViewDataChanged(ids, R.id.widgetListView);
            }
        } catch (Throwable ignored) {}
    }

    private static PendingIntent buildActivityIntent(Context context, int requestCode, String openTarget, String partyCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (openTarget != null) {
            intent.putExtra("openTarget", openTarget);
        }
        if (partyCode != null) {
            intent.putExtra("partyCode", partyCode);
        }
        intent.setData(Uri.parse("durgasarees://crmwidget/" + requestCode));
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, requestCode, intent, flags);
    }

    private static PendingIntent buildItemTemplateIntent(Context context, SharedPreferences widgetSp) {
        Intent intent = new Intent(context, CrmFollowUpWidgetProvider.class);
        intent.setAction(ACTION_WIDGET_ITEM);
        intent.putExtra("widgetNonce", getOrCreateWidgetNonce(context, widgetSp));
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.getBroadcast(context, 7100, intent, flags);
    }

    static boolean isIsoDate(String s) {
        return s != null && s.matches("^\\d{4}-\\d{2}-\\d{2}$");
    }

    static boolean resolveIsOverdue(JSONObject item, String todayStr) {
        String fuDate = item != null ? item.optString("followUpDate", "").trim() : "";
        if (isIsoDate(fuDate)) {
            return fuDate.compareTo(todayStr) < 0;
        }
        return item != null && item.optBoolean("isOverdue", false);
    }

    static boolean resolveIsToday(JSONObject item, String todayStr) {
        String fuDate = item != null ? item.optString("followUpDate", "").trim() : "";
        if (isIsoDate(fuDate)) {
            return fuDate.equals(todayStr);
        }
        return item != null && item.optBoolean("isToday", false);
    }

    static List<JSONObject> parseAndSortItems(String jsonStr, final String todayStr) {
        List<JSONObject> sortedItems = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(jsonStr != null ? jsonStr : "[]");
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null) sortedItems.add(obj);
            }
        } catch (Throwable ignored) {}

        Collections.sort(sortedItems, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                int rankA = resolveIsOverdue(a, todayStr) ? 0 : (resolveIsToday(a, todayStr) ? 1 : 2);
                int rankB = resolveIsOverdue(b, todayStr) ? 0 : (resolveIsToday(b, todayStr) ? 1 : 2);
                if (rankA != rankB) return Integer.compare(rankA, rankB);
                String da = a.optString("followUpDate", "");
                String db = b.optString("followUpDate", "");
                if (!da.isEmpty() && !db.isEmpty()) {
                    int cmp = da.compareTo(db);
                    if (cmp != 0) return cmp;
                } else if (!da.isEmpty()) {
                    return -1;
                } else if (!db.isEmpty()) {
                    return 1;
                }
                return Double.compare(b.optDouble("promisedAmount", 0), a.optDouble("promisedAmount", 0));
            }
        });
        return sortedItems;
    }

    private static void updateSingleWidget(Context context, AppWidgetManager awm, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_crm_followup);

        SharedPreferences widgetSp = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences callSp = context.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
        boolean isSuperAdmin = widgetSp.getBoolean(KEY_IS_SUPER_ADMIN, false)
                && callSp.getBoolean("is_super_admin", false);

        if (!isSuperAdmin) {
            widgetSp.edit()
                    .remove(KEY_ITEMS_JSON)
                    .remove(KEY_DUE_COUNT)
                    .remove(KEY_DUE_DATE)
                    .remove(KEY_LAST_CLICKED_CODE)
                    .apply();
            views.setTextViewText(R.id.widgetTitle, "Next CRM Follow-Up");
            views.setViewVisibility(R.id.widgetAssignBtn, View.GONE);
            views.setViewVisibility(R.id.widgetDueBadge, View.GONE);
            views.setViewVisibility(R.id.widgetListView, View.GONE);
            views.setViewVisibility(R.id.widgetEmptyText, View.VISIBLE);
            views.setTextViewText(R.id.widgetEmptyText, "Super Admin sign-in required");
            views.setOnClickPendingIntent(R.id.widgetRoot, buildActivityIntent(context, 7000, null, null));
            awm.updateAppWidget(appWidgetId, views);
            return;
        }

        views.setTextViewText(R.id.widgetTitle, "Next CRM Follow-Up");
        views.setViewVisibility(R.id.widgetAssignBtn, View.VISIBLE);
        views.setOnClickPendingIntent(R.id.widgetAssignBtn, buildActivityIntent(context, 7003, "crm_assign", null));
        views.setOnClickPendingIntent(R.id.widgetHeader, buildActivityIntent(context, 7001, "crm_followups", null));

        final String todayStr = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        List<JSONObject> sortedItems = parseAndSortItems(widgetSp.getString(KEY_ITEMS_JSON, "[]"), todayStr);

        int storedDueCount = widgetSp.getInt(KEY_DUE_COUNT, -1);
        String storedDueDate = widgetSp.getString(KEY_DUE_DATE, "");
        int dueCount = 0;
        if (storedDueCount >= 0 && todayStr.equals(storedDueDate)) {
            dueCount = storedDueCount;
        } else {
            for (JSONObject obj : sortedItems) {
                if (resolveIsOverdue(obj, todayStr) || resolveIsToday(obj, todayStr)) {
                    dueCount++;
                }
            }
        }

        views.setViewVisibility(R.id.widgetDueBadge, View.VISIBLE);
        views.setTextViewText(R.id.widgetDueBadge, dueCount + " Due");

        if (sortedItems.isEmpty()) {
            views.setViewVisibility(R.id.widgetListView, View.GONE);
            views.setViewVisibility(R.id.widgetEmptyText, View.VISIBLE);
            views.setTextViewText(R.id.widgetEmptyText, "All caught up — no pending follow-ups");
            views.setOnClickPendingIntent(R.id.widgetEmptyText, buildActivityIntent(context, 7002, "crm_followups", null));
            awm.updateAppWidget(appWidgetId, views);
            return;
        }

        views.setViewVisibility(R.id.widgetEmptyText, View.GONE);
        views.setViewVisibility(R.id.widgetListView, View.VISIBLE);

        Intent serviceIntent = new Intent(context, CrmFollowUpWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widgetListView, serviceIntent);
        views.setEmptyView(R.id.widgetListView, R.id.widgetEmptyText);
        views.setPendingIntentTemplate(R.id.widgetListView, buildItemTemplateIntent(context, widgetSp));

        awm.updateAppWidget(appWidgetId, views);
    }
}
