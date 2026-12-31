package com.hangout.backend;

import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/settlements")
@CrossOrigin(origins = "http://localhost:5173", allowCredentials = "true")
public class SettlementController {

    private final SettlementService settlementService;

    public SettlementController(SettlementService settlementService) {
        this.settlementService = settlementService;
    }

    public record PaymentRequest(String eventId, String recipientId, String amountCents) {}

    @GetMapping
    public ResponseEntity<?> getPayments(HttpSession session) {
        String userId = getUserId(session);
        if (userId == null) return unauthorized();
        return ResponseEntity.ok(settlementService.getActivity(userId));
    }

    @PostMapping(consumes = "application/json")
    public ResponseEntity<?> recordPayment(@RequestBody PaymentRequest request, HttpSession session) {
        String userId = getUserId(session);
        if (userId == null) return unauthorized();
        if (request == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Payment details are required."));
        }

        Settlement recorded = settlementService.recordPayment(
                userId, request.eventId(), request.recipientId(), request.amountCents());

        return ResponseEntity.status(HttpStatus.CREATED)
                .body(Map.of("id", recorded.getId(), "message", "Payment recorded. Awaiting confirmation."));
    }

    @PostMapping(value = "/{id}/{action}", consumes = "application/json")
    public ResponseEntity<?> resolvePayment(
            @PathVariable String id, @PathVariable String action, HttpSession session) {
        String userId = getUserId(session);
        if (userId == null) return unauthorized();

        settlementService.resolvePayment(userId, id, action);
        return ResponseEntity.ok(Map.of("message", "Payment updated."));
    }

    @ExceptionHandler(SettlementService.PaymentException.class)
    public ResponseEntity<?> handlePaymentError(SettlementService.PaymentException exception) {
        return ResponseEntity.status(exception.getStatus())
                .body(Map.of("error", exception.getMessage()));
    }

    private String getUserId(HttpSession session) {
        return (String) session.getAttribute("userId");
    }

    private ResponseEntity<?> unauthorized() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(Map.of("error", "Not logged in"));
    }
}
