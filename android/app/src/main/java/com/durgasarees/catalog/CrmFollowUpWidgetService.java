package com.durgasarees.catalog;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class CrmFollowUpWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new FollowUpRemoteViewsFactory(getApplicationContext());
    }

    static class FollowUpRemoteViewsFactory implements RemoteViewsService.RemoteViewsFactory {
        private final Context context;
        private List<JSONObject> items = new ArrayList<>();
        private String todayStr = "";
        private String lastClickedCode = "";
        private final NumberFormat inFormat = NumberFormat.getInstance(new Locale("en", "IN"));

        FollowUpRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            loadItems();
        }

        @Override
        public void onDataSetChanged() {
            loadItems();
        }

        private void loadItems() {
            todayStr = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            if (context == null) {
                items = new ArrayList<>();
                return;
            }
            SharedPreferences widgetSp = context.getSharedPreferences(CrmFollowUpWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences callSp = context.getSharedPreferences("ds_call_prefs", Context.MODE_PRIVATE);
            boolean isSuperAdmin = widgetSp.getBoolean(CrmFollowUpWidgetProvider.KEY_IS_SUPER_ADMIN, false)
                    && callSp.getBoolean("is_super_admin", false);
            if (!isSuperAdmin) {
                items = new ArrayList<>();
                lastClickedCode = "";
                return;
            }
            lastClickedCode = widgetSp.getString(CrmFollowUpWidgetProvider.KEY_LAST_CLICKED_CODE, "").trim();
            items = CrmFollowUpWidgetProvider.parseAndSortItems(
                    widgetSp.getString(CrmFollowUpWidgetProvider.KEY_ITEMS_JSON, "[]"),
                    todayStr
            );
        }

        @Override
        public void onDestroy() {
            items.clear();
        }

        @Override
        public int getCount() {
            return items != null ? items.size() : 0;
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (items == null || position < 0 || position >= items.size()) return null;

            JSONObject item = items.get(position);
            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_crm_followup_item);

            String partyCode = item.optString("partyCode", "").trim();
            String partyName = item.optString("partyName", "").trim();
            if (partyName.isEmpty()) partyName = partyCode.isEmpty() ? "Customer" : partyCode;
            String targetCode = !partyCode.isEmpty() ? partyCode : partyName;

            String station = item.optString("station", "").trim();
            String fuDate = item.optString("followUpDate", "").trim();
            boolean isOverdue = CrmFollowUpWidgetProvider.resolveIsOverdue(item, todayStr);
            boolean isToday = CrmFollowUpWidgetProvider.resolveIsToday(item, todayStr);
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

            boolean isSelected = !lastClickedCode.isEmpty()
                    && (lastClickedCode.equalsIgnoreCase(targetCode) || lastClickedCode.equalsIgnoreCase(partyName));
            rv.setInt(R.id.widgetItemRoot, "setBackgroundResource",
                    isSelected ? R.drawable.widget_row_selected_bg : R.drawable.widget_row_selector);

            rv.setTextViewText(R.id.widgetItemParty, partyName);
            rv.setTextColor(R.id.widgetItemParty, Color.parseColor(isSelected ? "#BE185D" : "#0F172A"));
            rv.setTextViewText(R.id.widgetItemTag, tagText);
            rv.setTextColor(R.id.widgetItemTag, tagColor);
            rv.setTextViewText(R.id.widgetItemNote, note.isEmpty() ? "Follow-up scheduled" : note);

            if (promisedAmount > 0) {
                rv.setViewVisibility(R.id.widgetItemAmount, View.VISIBLE);
                rv.setTextViewText(R.id.widgetItemAmount, "₹" + inFormat.format(Math.round(promisedAmount)));
            } else {
                rv.setViewVisibility(R.id.widgetItemAmount, View.GONE);
            }

            String docId = item.optString("docId", "").trim();

            Intent fillInIntent = new Intent();
            fillInIntent.putExtra("widgetAction", "open");
            fillInIntent.putExtra("partyCode", targetCode);
            fillInIntent.putExtra("partyName", partyName);
            fillInIntent.putExtra("docId", docId);
            rv.setOnClickFillInIntent(R.id.widgetItemRoot, fillInIntent);

            Intent doneFillIntent = new Intent();
            doneFillIntent.putExtra("widgetAction", "done");
            doneFillIntent.putExtra("partyCode", targetCode);
            doneFillIntent.putExtra("partyName", partyName);
            doneFillIntent.putExtra("docId", docId);
            rv.setOnClickFillInIntent(R.id.widgetItemDoneBtn, doneFillIntent);

            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}

