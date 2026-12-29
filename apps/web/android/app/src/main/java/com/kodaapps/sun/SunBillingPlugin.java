package com.kodaapps.sun;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.annotation.NonNull;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * EX-47: the personal plan, a monthly subscription of Google Play. The plugin only shows Google's
 * purchase window and hands over the purchase tokens; the server asks Google whether they are paid
 * and confirms them (supabase/functions/play-billing).
 */
@CapacitorPlugin(name = "SunBilling")
public class SunBillingPlugin extends Plugin implements PurchasesUpdatedListener {
    /** The ids created in Play Console. They can never be changed there. */
    private static final String PRODUCT_ID = "sun_personal";
    private static final String BASE_PLAN_ID = "mensual";

    private interface ProductReady {
        void run(ProductDetails product, ProductDetails.SubscriptionOfferDetails plan);
    }

    // Everything below runs on the main thread.
    private BillingClient client;
    private boolean connecting;
    private final List<PluginCall> waitingCalls = new ArrayList<>();
    private final List<Runnable> waitingWork = new ArrayList<>();
    private PluginCall buying;

    /** The price as Google Play shows it to this person, with their currency. */
    @PluginMethod
    public void product(PluginCall call) {
        connected(call, () -> withProduct(call, (product, plan) -> {
            JSObject result = new JSObject();
            List<ProductDetails.PricingPhase> phases = plan.getPricingPhases().getPricingPhaseList();
            result.put("price", phases.get(phases.size() - 1).getFormattedPrice());
            call.resolve(result);
        }));
    }

    /** Opens Google's purchase window. Resolves with the tokens, or rejects with CANCELED, OWNED... */
    @PluginMethod
    public void subscribe(PluginCall call) {
        String account = call.getString("account");
        if (account == null || account.isEmpty() || account.length() > 64) {
            call.reject("Missing account", "UNAVAILABLE");
            return;
        }
        connected(call, () -> withProduct(call, (product, plan) -> {
            if (buying != null) {
                call.reject("Already buying", "BUSY");
                return;
            }
            BillingFlowParams params = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(
                    BillingFlowParams.ProductDetailsParams.newBuilder()
                        .setProductDetails(product)
                        .setOfferToken(plan.getOfferToken())
                        .build()))
                .setObfuscatedAccountId(account)
                .build();
            buying = call;
            BillingResult result = client.launchBillingFlow(getActivity(), params);
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK && buying == call) {
                buying = null;
                reject(call, result);
            }
        }));
    }

    /** The subscriptions of the Google account of this phone that are active or waiting for payment. */
    @PluginMethod
    public void purchases(PluginCall call) {
        connected(call, () -> client.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build(),
            (result, purchases) -> onMain(() -> {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    call.resolve(toResult(purchases));
                } else {
                    reject(call, result);
                }
            })));
    }

    /** Google Play's own page to cancel the subscription or change the card. */
    @PluginMethod
    public void manage(PluginCall call) {
        Uri uri = Uri.parse("https://play.google.com/store/account/subscriptions?sku=" + PRODUCT_ID
            + "&package=" + getContext().getPackageName());
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri));
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException ex) {
            call.reject("Google Play unavailable", "UNAVAILABLE");
        }
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult result, List<Purchase> purchases) {
        onMain(() -> {
            PluginCall call = buying;
            buying = null;
            // Without a call (Sun was closed meanwhile) the web app finds it with purchases().
            if (call == null) return;
            if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) {
                call.resolve(toResult(purchases));
            } else {
                reject(call, result);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (client != null) client.endConnection();
        client = null;
    }

    private void withProduct(PluginCall call, ProductReady next) {
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
            .setProductList(Collections.singletonList(
                QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(PRODUCT_ID)
                    .setProductType(BillingClient.ProductType.SUBS)
                    .build()))
            .build();
        client.queryProductDetailsAsync(params, (result, details) -> onMain(() -> {
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                reject(call, result);
                return;
            }
            for (ProductDetails product : details.getProductDetailsList()) {
                List<ProductDetails.SubscriptionOfferDetails> plans = product.getSubscriptionOfferDetails();
                if (plans == null) continue;
                for (ProductDetails.SubscriptionOfferDetails plan : plans) {
                    // An offer (a free trial, say) has its own id; the plain monthly plan has none.
                    if (BASE_PLAN_ID.equals(plan.getBasePlanId()) && plan.getOfferId() == null) {
                        next.run(product, plan);
                        return;
                    }
                }
            }
            call.reject("Not on sale for this account", "NOT_FOUND");
        }));
    }

    private void connected(PluginCall call, Runnable work) {
        onMain(() -> {
            if (client == null) {
                client = BillingClient.newBuilder(getContext())
                    .setListener(this)
                    .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                    .enableAutoServiceReconnection()
                    .build();
            }
            if (client.isReady()) {
                work.run();
                return;
            }
            waitingCalls.add(call);
            waitingWork.add(work);
            if (connecting) return;
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                @Override
                public void onBillingSetupFinished(@NonNull BillingResult result) {
                    onMain(() -> finishConnection(result));
                }

                @Override
                public void onBillingServiceDisconnected() {
                    // The library connects again by itself at the next call.
                }
            });
        });
    }

    private void finishConnection(BillingResult result) {
        if (!connecting) return;
        connecting = false;
        List<PluginCall> calls = new ArrayList<>(waitingCalls);
        List<Runnable> work = new ArrayList<>(waitingWork);
        waitingCalls.clear();
        waitingWork.clear();
        boolean ok = client != null && result.getResponseCode() == BillingClient.BillingResponseCode.OK;
        for (int i = 0; i < calls.size(); i++) {
            if (ok) work.get(i).run();
            else reject(calls.get(i), result);
        }
    }

    private void onMain(Runnable work) {
        if (getActivity() != null) getActivity().runOnUiThread(work);
    }

    private static JSObject toResult(List<Purchase> purchases) {
        JSArray list = new JSArray();
        for (Purchase purchase : purchases) {
            JSObject item = new JSObject();
            item.put("token", purchase.getPurchaseToken());
            item.put("pending", purchase.getPurchaseState() == Purchase.PurchaseState.PENDING);
            item.put("acknowledged", purchase.isAcknowledged());
            list.put(item);
        }
        JSObject result = new JSObject();
        result.put("purchases", list);
        return result;
    }

    private static void reject(PluginCall call, BillingResult result) {
        String code;
        switch (result.getResponseCode()) {
            case BillingClient.BillingResponseCode.USER_CANCELED:
                code = "CANCELED";
                break;
            case BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED:
                code = "OWNED";
                break;
            case BillingClient.BillingResponseCode.NETWORK_ERROR:
            case BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE:
                code = "OFFLINE";
                break;
            default:
                code = "UNAVAILABLE";
        }
        call.reject("Google Play: " + result.getResponseCode() + " " + result.getDebugMessage(), code);
    }
}
