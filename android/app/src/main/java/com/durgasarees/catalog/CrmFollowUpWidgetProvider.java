package com.durgasarees.catalog;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.NumberFormat;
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

    private static final int[] ROW_IDS = { R.id.widgetRow1, R.id.widgetRow2, R.id.widgetRow3 };
    private static final int[] PARTY_IDS = { R.id.widgetRowParty1, R.id.widgetRowParty2, R.id.widgetRowParty3 };
    private static final int[] TAG_IDS = { R.id.widgetRowTag1, R.id.widgetRowTag2, R.id.widgetRowTag3 };
    private static final int[] NOTE_IDS = { R.id.widgetRowNote1, R.id.widgetRowNote2, R.id.widgetRowNote3 };
    private static final int[] AMOUNT_IDS = { R.id.widgetRowAmount1, R.id.widgetRowAmount2, R.id.widgetRowAmount3 };

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (context == null || appWidgetManager == null || appWidgetIds == null) return;
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }

    public static void refreshAllWidgets(Context context) {
        if (context == null) return;
        try {
            AppWidgetManager awm = AppWidgetManager.getInstance(context);
            if (awm == null) return;
            ComponentName cn = new ComponentName(context, CrmFollowUpWidgetProvider.class);
            int[] ids = awm.getAppWidgetIds(cn);
            if (ids != null) {
                for (int id : ids) {
                    updateSingleWidget(context, awm, id);
                }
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

    private static boolean isIsoDate(String s) {
        return s != null && s.matches("^\\d{4}-\\d{2}-\\d{2}$");
    }

    private static boolean resolveIsOverdue(JSONObject item, String todayStr) {
        String fuDate = item != null ? item.optString("followUpDate", "").trim() : "";
        if (isIsoDate(fuDate)) {
            return fuDate.compareTo(todayStr) < 0;
        }
        return item != null && item.optBoolean("isOverdue", false);
    }

    private static boolean resolveIsToday(JSONObject item, String todayStr) {
        String fuDate = item != null ? item.optString("followUpDate", "").trim() : "";
        if (isIsoDate(fuDate)) {
            return fuDate.equals(todayStr);
        }
        return item != null && item.optBoolean("isToday", false);
    }

    private static void updateSingleWidget(Context context, AppWidgetManager awm, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_crm_followup);

        SharedPreferences widgetSp = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences callSp = context.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
        boolean isSuperAdmin = widgetSp.getBoolean(KEY_IS_SUPER_ADMIN, false)
                && callSp.getBoolean("is_super_admin", false);

        if (!isSuperAdmin) {
            widgetSp.edit().remove(KEY_ITEMS_JSON).remove(KEY_DUE_COUNT).remove(KEY_DUE_DATE).apply();
            views.setTextViewText(R.id.widgetTitle, "Next CRM Follow-Up");
            views.setViewVisibility(R.id.widgetDueBadge, View.GONE);
            views.setViewVisibility(R.id.widgetRowsContainer, View.GONE);
            views.setViewVisibility(R.id.widgetEmptyText, View.VISIBLE);
            views.setTextViewText(R.id.widgetEmptyText, "Super Admin sign-in required");
            for (int rowId : ROW_IDS) {
                views.setViewVisibility(rowId, View.GONE);
            }
            views.setOnClickPendingIntent(R.id.widgetRoot, buildActivityIntent(context, 7000, null, null));
            awm.updateAppWidget(appWidgetId, views);
            return;
        }

        views.setTextViewText(R.id.widgetTitle, "Next CRM Follow-Up");
        views.setOnClickPendingIntent(R.id.widgetHeader, buildActivityIntent(context, 7001, "crm_followups", null));

        String jsonStr = widgetSp.getString(KEY_ITEMS_JSON, "[]");
        List<JSONObject> sortedItems = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(jsonStr != null ? jsonStr : "[]");
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null) sortedItems.add(obj);
            }
        } catch (Throwable ignored) {}

        final String todayStr = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());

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
            views.setViewVisibility(R.id.widgetRowsContainer, View.GONE);
            views.setViewVisibility(R.id.widgetEmptyText, View.VISIBLE);
            views.setTextViewText(R.id.widgetEmptyText, "All caught up — no pending follow-ups");
            for (int rowId : ROW_IDS) {
                views.setViewVisibility(rowId, View.GONE);
            }
            views.setOnClickPendingIntent(R.id.widgetEmptyText, buildActivityIntent(context, 7002, "crm_followups", null));
            awm.updateAppWidget(appWidgetId, views);
            return;
        }

        views.setViewVisibility(R.id.widgetEmptyText, View.GONE);
        views.setViewVisibility(R.id.widgetRowsContainer, View.VISIBLE);

        NumberFormat inFormat = NumberFormat.getInstance(new Locale("en", "IN"));
        int maxRows = Math.min(3, sortedItems.size());

        for (int i = 0; i < ROW_IDS.length; i++) {
            if (i >= maxRows) {
                views.setViewVisibility(ROW_IDS[i], View.GONE);
                continue;
            }
            JSONObject item = sortedItems.get(i);
            String partyCode = item.optString("partyCode", "").trim();
            String partyName = item.optString("partyName", "").trim();
            if (partyName.isEmpty()) partyName = partyCode.isEmpty() ? "Customer" : partyCode;
            String targetCode = !partyCode.isEmpty() ? partyCode : partyName;

            String station = item.optString("station", "").trim();
            String fuDate = item.optString("followUpDate", "").trim();
            boolean isOverdue = resolveIsOverdue(item, todayStr);
            boolean isToday = resolveIsToday(item, todayStr);
            double promisedAmount = item.optDouble("promisedAmount", 0);
            String note = item.optString("note", "").trim();

            String dateLabel;
            int tagColor;
            if (isOverdue) {
                dateLabel = fuDate.isEmpty() ? "Overdue" : ("Overdue " + fuDate);
                tagColor = Color.parseColor("#DC2626");
            } else if (isToday) {
                dateLabel = "Today";
                tagColor = Color.parseColor("#D97706");
            } else {
                dateLabel = fuDate.isEmpty() ? "Upcoming" : fuDate;
                tagColor = Color.parseColor("#0369A1");
            }

            String tagText = station.isEmpty() ? dateLabel : (station + " • " + dateLabel);

            views.setViewVisibility(ROW_IDS[i], View.VISIBLE);
            views.setTextViewText(PARTY_IDS[i], partyName);
            views.setTextViewText(TAG_IDS[i], tagText);
            views.setTextColor(TAG_IDS[i], tagColor);

            if (note.isEmpty()) {
                views.setTextViewText(NOTE_IDS[i], "Follow-up scheduled");
            } else {
                views.setTextViewText(NOTE_IDS[i], note);
            }

            if (promisedAmount > 0) {
                views.setViewVisibility(AMOUNT_IDS[i], View.VISIBLE);
                views.setTextViewText(AMOUNT_IDS[i], "₹" + inFormat.format(Math.round(promisedAmount)));
            } else {
                views.setViewVisibility(AMOUNT_IDS[i], View.GONE);
            }

            views.setOnClickPendingIntent(ROW_IDS[i], buildActivityIntent(context, 7101 + i, "party_report", targetCode));
        }

        awm.updateAppWidget(appWidgetId, views);
    }
}

