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
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class CrmFollowUpWidgetProvider extends AppWidgetProvider {
    public static final String PREFS_NAME = "ds_crm_widget_prefs";
    public static final String KEY_IS_SUPER_ADMIN = "isSuperAdmin";
    public static final String KEY_ITEMS_JSON = "crm_widget_items_json";
    public static final String KEY_DUE_COUNT = "crm_widget_due_count";
    public static final String KEY_DUE_DATE = "crm_widget_due_date";
    public static final String KEY_LAST_CLICKED_CODE = "crm_widget_last_clicked_code";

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

    private static PendingIntent buildItemTemplateIntent(Context context) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.getActivity(context, 7100, intent, flags);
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
            views.setViewVisibility(R.id.widgetDueBadge, View.GONE);
            views.setViewVisibility(R.id.widgetListView, View.GONE);
            views.setViewVisibility(R.id.widgetEmptyText, View.VISIBLE);
            views.setTextViewText(R.id.widgetEmptyText, "Super Admin sign-in required");
            views.setOnClickPendingIntent(R.id.widgetRoot, buildActivityIntent(context, 7000, null, null));
            awm.updateAppWidget(appWidgetId, views);
            return;
        }

        views.setTextViewText(R.id.widgetTitle, "Next CRM Follow-Up");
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
        views.setPendingIntentTemplate(R.id.widgetListView, buildItemTemplateIntent(context));

        awm.updateAppWidget(appWidgetId, views);
    }
}
