package com.datalink.datasource;

import com.datalink.common.ApiResponse;
import com.datalink.common.AuthContext;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/datasource")
public class DatasourceController {
    private final DatasourceService service;

    public DatasourceController(DatasourceService service) {
        this.service = service;
    }

    @GetMapping
    public ApiResponse<List<DatasourceDTO.View>> list() {
        return ApiResponse.ok(service.list());
    }

    @GetMapping("/{id}")
    public ApiResponse<DatasourceDTO.View> get(@PathVariable Long id) {
        return ApiResponse.ok(service.getView(id));
    }

    @PostMapping
    public ApiResponse<DatasourceDTO.View> create(@Valid @RequestBody DatasourceDTO.CreateRequest req) {
        AuthContext.requireAnyRole("ADMIN", "DBA");
        return ApiResponse.ok(service.create(req));
    }

    @PutMapping("/{id}")
    public ApiResponse<DatasourceDTO.View> update(@PathVariable Long id, @Valid @RequestBody DatasourceDTO.UpdateRequest req) {
        AuthContext.requireAnyRole("ADMIN", "DBA");
        return ApiResponse.ok(service.update(id, req));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable Long id) {
        AuthContext.requireAnyRole("ADMIN", "DBA");
        service.delete(id);
        return ApiResponse.ok();
    }

    @PostMapping("/test")
    public ApiResponse<DatasourceDTO.TestResult> testNew(@Valid @RequestBody DatasourceDTO.CreateRequest req) {
        AuthContext.requireAnyRole("ADMIN", "DBA");
        return ApiResponse.ok(service.testNew(req));
    }

    @PostMapping("/{id}/test")
    public ApiResponse<DatasourceDTO.TestResult> testExisting(@PathVariable Long id) {
        return ApiResponse.ok(service.testExisting(id));
    }
}
