package com.hangout.backend;

import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Map;

@RestController
@RequestMapping("/gift-pools")
@CrossOrigin(origins = "http://localhost:5173", allowCredentials = "true")
public class GiftPoolController {

    private final GiftPoolService service;
    public GiftPoolController(GiftPoolService service) { this.service = service; }

    @GetMapping
    public ResponseEntity<?> list(HttpSession session) {
        return ResponseEntity.ok(service.list(userId(session)));
    }

    @PostMapping
    public ResponseEntity<?> create(@RequestBody GiftPoolService.CreateRequest request,
                                    HttpSession session) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(service.create(userId(session), request));
    }

    @PostMapping("/{poolId}/contributions")
    public ResponseEntity<?> record(@PathVariable String poolId,
                                    @RequestBody GiftPoolService.ContributionRequest request,
                                    HttpSession session) {
        return ResponseEntity.ok(service.record(userId(session), poolId, request));
    }

    @PostMapping("/{poolId}/contributions/{contributionId}/{action}")
    public ResponseEntity<?> resolve(@PathVariable String poolId,
                                     @PathVariable String contributionId,
                                     @PathVariable String action, HttpSession session) {
        return ResponseEntity.ok(service.resolve(userId(session), poolId, contributionId, action));
    }

    @PostMapping("/{poolId}/{action}")
    public ResponseEntity<?> setClosed(@PathVariable String poolId, @PathVariable String action,
                                       HttpSession session) {
        String userId = userId(session);
        if (!"close".equals(action) && !"reopen".equals(action)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Unknown gift pool action."));
        }
        return ResponseEntity.ok(service.setClosed(userId, poolId, "close".equals(action)));
    }

    private String userId(HttpSession session) {
        String id = (String) session.getAttribute("userId");
        if (id == null) throw new GiftPoolService.GiftException(HttpStatus.UNAUTHORIZED, "Not logged in.");
        return id;
    }

    @ExceptionHandler(GiftPoolService.GiftException.class)
    public ResponseEntity<?> handleError(GiftPoolService.GiftException error) {
        return ResponseEntity.status(error.getStatus()).body(Map.of("error", error.getMessage()));
    }
}
